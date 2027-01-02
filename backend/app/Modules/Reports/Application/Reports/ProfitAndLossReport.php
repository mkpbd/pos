<?php

namespace App\Modules\Reports\Application\Reports;

use App\Modules\Reports\Application\Contracts\Report;
use App\Modules\Reports\Application\ReportContext;
use App\Modules\Reports\Application\ReportResult;
use App\Modules\Reports\Application\Support\SalesFacts;
use App\Modules\Reports\Application\Support\Sql;
use App\Modules\Reports\Domain\ColumnType;
use App\Modules\Reports\Domain\ReportColumn;
use App\Modules\Reports\Domain\ReportDefinition;
use App\Modules\Reports\Domain\ReportGroup;
use App\Modules\Reports\Domain\ReportParam;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Profit and loss statement for the period, compared with the previous period of the same
 * length (immediately before `date_from`). Rows are statement lines in order; amounts are
 * signed so that each subtotal is the sum of the lines above it in its section:
 *
 *   Gross sales                      + (SalesFacts: POS and delivered web orders)
 *   Discounts                        −
 *   Returns                          −
 *   = Net sales                      (excluding tax)
 *   Delivery income                  + (web orders' delivery and COD fees, net of refunds)
 *   = Total revenue
 *   Cost of goods sold               − (stock ledger cost of goods out, minus restocked returns;
 *                                       landed costs included through weighted average cost)
 *   = Gross profit
 *   Operating expenses, per category − (Expenses module, type expense, voided excluded, by
 *                                       occurred_on; includes on-account expenses such as
 *                                       landed cost on stock already sold, SC3)
 *   Salaries and bonuses           − (approved payroll runs, OPS1: on the last day of their month,
 *                                       like the payroll journal; cancelled runs excluded)
 *   Stock lost, less stock found   ∓ (posted stock adjustments and stocktakes at cost; opening
 *                                       stock excluded)
 *   Till differences               ∓ (counted − expected cash of closed tills)
 *   = Total operating expenses
 *   Other income, per category       + (Expenses module, type income)
 *   = Total other income
 *   = Net profit                     = gross profit − operating expenses + other income
 *
 * The last three of the expenses are listed only when there is an amount. Tax is not revenue (see
 * the tax report). Needs `reports.financial`.
 *
 * `meta.salary_categories`: expense categories that look like wages while payroll is counted too —
 * a shop that used to enter salaries by hand may be counting them twice. The same for tax (TDS) and
 * provident fund handed over: the salaries here are gross, so both are in them already.
 */
class ProfitAndLossReport implements Report
{
    private const WAGES = '/\b(salar|wage|payroll|tds\b|pf\b|provident)|বেতন|মজুরি|ভবিষ্য/iu';

    public function __construct(private readonly SalesFacts $facts) {}

    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'profit_and_loss',
            title: 'Profit and loss',
            description: 'Revenue, cost of goods sold, gross profit, operating expenses by category with salaries, lost stock and till differences, other income and net profit, compared with the previous period.',
            group: ReportGroup::Finance,
            permission: 'reports.financial',
            params: [ReportParam::dateFrom(), ReportParam::dateTo(), ReportParam::branch()],
            columns: [
                ReportColumn::text('label', 'Line', sortable: false),
                new ReportColumn('amount', 'This period', ColumnType::Money, sortable: false),
                new ReportColumn('previous_amount', 'Previous period', ColumnType::Money, sortable: false),
                new ReportColumn('change', 'Change', ColumnType::Money, sortable: false),
                new ReportColumn('change_pct', 'Change %', ColumnType::Percent, sortable: false),
            ],
            defaultSort: null,
            totals: false,
            paginated: false,
        );
    }

    /**
     * @return array{date_from: string, date_to: string}
     */
    public static function previousPeriod(string $from, string $to): array
    {
        $days = (int) CarbonImmutable::parse($from)->diffInDays(CarbonImmutable::parse($to)) + 1;
        $previousTo = CarbonImmutable::parse($from)->subDay();

        return ['date_from' => $previousTo->subDays($days - 1)->toDateString(), 'date_to' => $previousTo->toDateString()];
    }

    /**
     * Whole months are compared with as many whole months before. Salaries stand on the last day of a
     * month: the 31 days before December hold two of them (31 October and 30 November).
     *
     * @return array{date_from: string, date_to: string}|null null when the period is not made of whole months
     */
    private static function monthsBefore(string $from, string $to): ?array
    {
        $first = CarbonImmutable::parse($from);
        $last = CarbonImmutable::parse($to);
        if ($first->day !== 1 || ! $last->isLastOfMonth()) {
            return null;
        }
        $months = ($last->year - $first->year) * 12 + $last->month - $first->month + 1;

        return ['date_from' => $first->subMonths($months)->toDateString(), 'date_to' => $first->subDay()->toDateString()];
    }

    public function run(ReportContext $context): ReportResult
    {
        $previous = self::monthsBefore($context->from(), $context->to()) ?? self::previousPeriod($context->from(), $context->to());
        $current = $this->statement($context, $context->from(), $context->to());
        $before = $this->statement($context, $previous['date_from'], $previous['date_to']);

        // Lines of both periods, in the current period's order (categories only in the previous one appended).
        $order = array_keys($current);
        foreach (array_keys($before) as $key) {
            if (! in_array($key, $order, true)) {
                $order[] = $key;
            }
        }
        $order = self::ordered($order, $current + $before);

        $rows = [];
        foreach ($order as $key) {
            $line = $current[$key] ?? $before[$key];
            $amount = $current[$key]['amount'] ?? '0.00';
            $previousAmount = $before[$key]['amount'] ?? '0.00';
            $change = Decimal::sub($amount, $previousAmount, 2);
            $rows[] = [
                'key' => $key,
                'label' => $line['label'],
                'section' => $line['section'],
                'kind' => $line['kind'],
                'level' => $line['kind'] === 'line' && in_array($line['section'], ['expenses', 'other_income'], true) ? 1 : 0,
                'amount' => $amount,
                'previous_amount' => $previousAmount,
                'change' => $change,
                'change_pct' => Decimal::isZero($previousAmount) ? null : Sql::percent($change, ltrim($previousAmount, '-')),
            ];
        }

        return ReportResult::rows($rows, null, meta: [
            'previous_period' => $previous,
            'summary' => [
                'net_sales' => $current['net_sales']['amount'],
                'gross_profit' => $current['gross_profit']['amount'],
                'net_profit' => $current['net_profit']['amount'],
                'previous_net_profit' => $before['net_profit']['amount'],
            ],
            'salary_categories' => self::salariesEnteredByHand($current),
        ]);
    }

    /**
     * @param  array<string, array<string, mixed>>  $lines
     * @return list<string>
     */
    private static function salariesEnteredByHand(array $lines): array
    {
        if (! isset($lines['payroll'])) {
            return [];
        }

        return array_values(array_map(fn (array $line) => $line['label'], array_filter(
            $lines,
            fn (array $line, string $key) => str_starts_with($key, 'expense:') && preg_match(self::WAGES, $line['label']) === 1,
            ARRAY_FILTER_USE_BOTH,
        )));
    }

    /**
     * Keeps category lines inside their section, by name, before the section's subtotal.
     *
     * @param  list<string>  $keys
     * @param  array<string, array<string, mixed>>  $lines
     * @return list<string>
     */
    private static function ordered(array $keys, array $lines): array
    {
        $sections = ['revenue' => [], 'cost' => [], 'expenses' => [], 'other_income' => [], 'result' => []];
        foreach ($keys as $key) {
            $sections[$lines[$key]['section']][] = $key;
        }
        $place = function (array $section, string $subtotal) use ($lines): array {
            $categories = array_values(array_filter($section, fn ($k) => $k !== $subtotal));
            usort($categories, fn (string $a, string $b) => strcmp(mb_strtolower($lines[$a]['label']), mb_strtolower($lines[$b]['label'])) ?: strcmp($a, $b));

            return [...$categories, $subtotal];
        };

        return [
            ...$sections['revenue'],
            ...$sections['cost'],
            ...$place($sections['expenses'], 'total_expenses'),
            ...$place($sections['other_income'], 'total_other_income'),
            ...$sections['result'],
        ];
    }

    /**
     * @return array<string, array{label: string, section: string, kind: string, amount: string}>
     */
    private function statement(ReportContext $context, string $from, string $to): array
    {
        $sales = $this->facts->totals($context, $from, $to);
        $negate = fn (string $v) => Decimal::negate($v, 2);
        $line = fn (string $label, string $section, string $amount, string $kind = 'line') => ['label' => $label, 'section' => $section, 'kind' => $kind, 'amount' => $amount];

        $totalRevenue = Decimal::add($sales['net_sales'], $sales['delivery_income'], 2);
        $grossProfit = Decimal::sub($totalRevenue, $sales['cost'], 2);
        $lines = [
            'gross_sales' => $line('Gross sales', 'revenue', $sales['gross']),
            'discounts' => $line('Discounts', 'revenue', $negate($sales['discounts'])),
            'returns' => $line('Returns', 'revenue', $negate($sales['returns'])),
            'net_sales' => $line('Net sales', 'revenue', $sales['net_sales'], 'subtotal'),
            'delivery_income' => $line('Delivery income', 'revenue', $sales['delivery_income']),
            'total_revenue' => $line('Total revenue', 'revenue', $totalRevenue, 'subtotal'),
            'cost_of_goods_sold' => $line('Cost of goods sold', 'cost', $negate($sales['cost'])),
            'gross_profit' => $line('Gross profit', 'cost', $grossProfit, 'subtotal'),
        ];

        $expenses = '0.00';
        foreach ($this->entries($context, 'expense', $from, $to) as $entry) {
            $lines['expense:'.$entry->category_id] = $line((string) $entry->name, 'expenses', $negate(Sql::money($entry->amount)));
            $expenses = Decimal::add($expenses, Sql::money($entry->amount), 2);
        }
        $others = [
            'payroll' => ['Salaries and bonuses', $this->payroll($context, $from, $to)],
            'stock_losses' => ['Stock lost, less stock found', $this->stockLosses($context, $from, $to)],
            'till_differences' => ['Till differences', $this->tillShortages($context, $from, $to)],
        ];
        foreach ($others as $key => [$label, $cost]) {
            if (! Decimal::isZero($cost)) {
                $lines[$key] = $line($label, 'expenses', $negate($cost));
                $expenses = Decimal::add($expenses, $cost, 2);
            }
        }
        $lines['total_expenses'] = $line('Total operating expenses', 'expenses', $negate($expenses), 'subtotal');

        $income = '0.00';
        foreach ($this->entries($context, 'income', $from, $to) as $entry) {
            $lines['income:'.$entry->category_id] = $line((string) $entry->name, 'other_income', Sql::money($entry->amount));
            $income = Decimal::add($income, Sql::money($entry->amount), 2);
        }
        $lines['total_other_income'] = $line('Total other income', 'other_income', $income, 'subtotal');
        $lines['net_profit'] = $line('Net profit', 'result', Decimal::add(Decimal::sub($grossProfit, $expenses, 2), $income, 2), 'total');

        return $lines;
    }

    /**
     * What the shop's staff cost: gross pay and the employer's provident fund, less deductions that
     * stay with the shop — the salaries account of the payroll journal (PayrollRunRule).
     */
    private function payroll(ReportContext $context, string $from, string $to): string
    {
        $query = DB::table('payroll_lines as l')->join('payroll_runs as r', 'r.id', '=', 'l.payroll_run_id')
            ->where('r.organization_id', $context->organizationId)
            ->whereNotNull('r.approved_at')
            ->where('r.status', '<>', 'cancelled')
            // The month's last day lies in the period.
            ->where('r.period', '>=', substr($from, 0, 7))
            ->where('r.period', '<', CarbonImmutable::parse($to)->addDay()->format('Y-m'));
        $context->scopeBranches($query, 'r.branch_id');

        return Sql::money($query->sum(DB::raw('l.gross_earned + l.pf_employer - l.other_deductions + l.rounding')));
    }

    /**
     * Stock written off or missing at cost, less stock found (negative when more was found).
     */
    private function stockLosses(ReportContext $context, string $from, string $to): string
    {
        $posted = 'COALESCE(a.approved_at, a.created_at)';
        $query = DB::table('stock_adjustment_lines as l')->join('stock_adjustments as a', 'a.id', '=', 'l.stock_adjustment_id')
            ->where('a.organization_id', $context->organizationId)
            ->where('a.status', 'posted')
            ->where('a.reason', '<>', 'opening')
            ->whereRaw("{$posted} >= ?", [$context->fromInstant($from)])
            ->whereRaw("{$posted} < ?", [$context->toInstant($to)]);
        $context->scopeBranches($query, 'a.branch_id');

        return Sql::money($query->sum(DB::raw('ROUND(-l.quantity * l.unit_cost, 2)')));
    }

    /**
     * Cash missing when tills were counted, less cash that was too much.
     */
    private function tillShortages(ReportContext $context, string $from, string $to): string
    {
        $query = DB::table('cash_register_sessions')
            ->where('organization_id', $context->organizationId)
            ->where('status', 'closed')
            ->where('closed_at', '>=', $context->fromInstant($from))
            ->where('closed_at', '<', $context->toInstant($to));
        $context->scopeBranches($query, 'branch_id');

        return Decimal::negate(Sql::money($query->sum('variance')), 2);
    }

    /**
     * Expense or income totals per category over [from, to] (business dates), voided excluded.
     *
     * @return list<object>
     */
    private function entries(ReportContext $context, string $type, string $from, string $to): array
    {
        $query = DB::table('expenses as e')
            ->join('expense_categories as c', 'c.id', '=', 'e.expense_category_id')
            ->where('e.organization_id', $context->organizationId)
            ->where('e.type', $type)
            ->whereNull('e.voided_at')
            ->where('e.occurred_on', '>=', $from)
            ->where('e.occurred_on', '<', CarbonImmutable::parse($to)->addDay()->toDateString());
        $context->scopeBranches($query, 'e.branch_id');

        return $query->groupBy('e.expense_category_id', 'c.name')
            ->orderBy('c.name')
            ->get(['e.expense_category_id as category_id', 'c.name', DB::raw('SUM(e.amount) as amount')])
            ->all();
    }
}
