<?php

namespace App\Modules\Accounting\Application\Statements;

use App\Modules\Accounting\Application\Queries\AccountBalances;
use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Domain\AccountType;
use App\Modules\Accounting\Domain\StatementGroup as G;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * ACC3b: the statement of financial position and the profit and loss statement, from the
 * journals, grouped under statement heads (StatementGroup) with the chart's account tree under
 * each head, and optionally a comparison period (amount, change and change %).
 *
 * Every row carries its amount for every view level; the client picks the level:
 *   summary   section, head, head_total, total, result and grand_total rows (heads show totals)
 *   standard  + top-level accounts (depth 0, sub-accounts rolled into them) and equity lines
 *   detailed  + sub-accounts (depth ≥ 1)
 * Account amounts are on the account's normal side and include its sub-accounts. Accounts are
 * listed when they (or a sub-account) have journal lines in either period.
 *
 * Financial position, as of a day:
 *   ASSETS                 Non-current assets, Current assets           = Total assets
 *   EQUITY AND LIABILITIES Equity (accounts, profit of earlier years, current-year profit),
 *                          Non-current liabilities, Current liabilities  (= Total liabilities)
 *                                                                        = Total equity and liabilities
 * Profit and loss, for a period:
 *   Revenue − Cost of sales = Gross profit − Operating expenses = Operating profit
 *   + Other income − Other expenses = Net profit
 *
 * ACC3c cash flow, for a period (indirect method): every journal balances, so the change in the
 * money accounts equals the credit − debit movement of all other accounts:
 *   OPERATING  Net profit, then the movement of current assets (other than money) and current
 *              liabilities                                                  = Net cash from operating
 *   INVESTING  Non-current assets                                           = Net cash from investing
 *   FINANCING  Equity, non-current liabilities                              = Net cash from financing
 *   Net change in cash + Cash at the beginning = Cash at the end (money accounts)
 *
 * ACC3c trial balance, for a period: per account the opening balance (all lines before the
 * period, as the account ledger), the period's debits and credits and the closing balance, the
 * balances in the debit or the credit column; heads per account type. Rows: {key, kind:
 * head|account|head_total|grand_total, label_key, label, depth, account, opening_debit,
 * opening_credit, debit, credit, closing_debit, closing_credit}. A parent account shows its
 * balance with sub-accounts (netted); heads and the total add the debit and credit columns.
 */
class FinancialStatements
{
    public const FINANCIAL_POSITION = 'financial_position';

    public const PROFIT_AND_LOSS = 'profit_and_loss';

    public const CASH_FLOW = 'cash_flow';

    public const TRIAL_BALANCE = 'trial_balance';

    /** ACC3c: trial balance heads, one per account type. */
    private const TRIAL_HEADS = [
        AccountType::ASSET => 'assets', AccountType::LIABILITY => 'liabilities', AccountType::EQUITY => 'equity',
        AccountType::INCOME => 'income', AccountType::EXPENSE => 'expenses',
    ];

    /** ACC3c: trial balance amount columns. */
    public const TRIAL_COLUMNS = ['opening_debit', 'opening_credit', 'debit', 'credit', 'closing_debit', 'closing_credit'];

    /** English labels (exports; the client has its own translations by key). */
    public const LABELS = [
        'assets' => 'Assets',
        'equity_and_liabilities' => 'Equity and liabilities',
        G::NON_CURRENT_ASSETS => 'Non-current assets',
        G::CURRENT_ASSETS => 'Current assets',
        G::EQUITY => 'Equity',
        G::NON_CURRENT_LIABILITIES => 'Non-current liabilities',
        G::CURRENT_LIABILITIES => 'Current liabilities',
        G::REVENUE => 'Revenue',
        G::COST_OF_SALES => 'Cost of sales',
        G::OPERATING_EXPENSES => 'Operating expenses',
        G::OTHER_INCOME => 'Other income',
        G::OTHER_EXPENSES => 'Other expenses',
        'earlier_profit' => 'Profit of earlier years',
        'current_year_profit' => 'Current-year profit',
        'total_assets' => 'Total assets',
        'total_liabilities' => 'Total liabilities',
        'total_equity_and_liabilities' => 'Total equity and liabilities',
        'gross_profit' => 'Gross profit',
        'operating_profit' => 'Operating profit',
        'net_profit' => 'Net profit',
        'operating_activities' => 'Operating activities',
        'investing_activities' => 'Investing activities',
        'financing_activities' => 'Financing activities',
        'net_cash_operating' => 'Net cash from operating activities',
        'net_cash_investing' => 'Net cash from investing activities',
        'net_cash_financing' => 'Net cash from financing activities',
        'net_change_in_cash' => 'Net change in cash',
        'opening_cash' => 'Cash at the beginning',
        'closing_cash' => 'Cash at the end',
        'liabilities' => 'Liabilities',
        'income' => 'Income',
        'expenses' => 'Expenses',
        'total' => 'Total',
    ];

    /** Asset / liability system accounts that may sit on either side (not "wrong side"). */
    private const EITHER_SIDE = [SystemAccount::SUSPENSE, SystemAccount::EXCHANGE_CLEARING];

    public function __construct(
        private readonly AccountBalances $balances,
        private readonly AccountingSettings $settings,
    ) {}

    /**
     * @param  list<string>|null  $branchIds  null = whole organization
     * @return array{rows: list<array<string, mixed>>, checks: list<array<string, mixed>>, fiscal_year_start: string}
     */
    public function financialPosition(string $organizationId, ?array $branchIds, string $asOf, ?string $compareAsOf): array
    {
        $chart = StatementChart::load($organizationId);
        $current = $this->positionFigures($organizationId, $branchIds, $asOf, $chart);
        $compare = $compareAsOf !== null ? $this->positionFigures($organizationId, $branchIds, $compareAsOf, $chart) : null;
        $rows = new StatementRows($compare !== null);

        $rows->section('assets');
        $assets = $rows->heads([G::NON_CURRENT_ASSETS, G::CURRENT_ASSETS], $chart, $current, $compare);
        $rows->total('total_assets', ...$assets);

        $rows->section('equity_and_liabilities');
        $extra = [
            ['earlier_profit', $current['earlier_profit'], $compare['earlier_profit'] ?? null],
            ['current_year_profit', $current['current_year_profit'], $compare['current_year_profit'] ?? null],
        ];
        $equity = $rows->heads([G::EQUITY], $chart, $current, $compare, $extra);
        $liabilities = $rows->heads([G::NON_CURRENT_LIABILITIES, G::CURRENT_LIABILITIES], $chart, $current, $compare);
        $rows->total('total_liabilities', ...$liabilities);
        $rows->grandTotal('total_equity_and_liabilities', ...StatementRows::sum([$equity, $liabilities]));

        $difference = Decimal::sub($assets[0], Decimal::add($equity[0], $liabilities[0], 2), 2);
        $checks = [
            ['key' => 'balanced', 'ok' => Decimal::isZero($difference), 'difference' => $difference],
            $this->wrongSide($chart, $current['own']),
            $this->suspense($chart, $current['own']),
            ...$this->postingChecks($organizationId),
        ];

        return ['rows' => $rows->all(), 'checks' => $checks, 'fiscal_year_start' => $this->settings->fiscalYearStart($organizationId, $asOf)];
    }

    /**
     * @param  list<string>|null  $branchIds
     * @param  array{0: string, 1: string}|null  $comparePeriod  [from, to]
     * @return array{rows: list<array<string, mixed>>, checks: list<array<string, mixed>>, fiscal_year_start: string}
     */
    public function profitAndLoss(string $organizationId, ?array $branchIds, string $from, string $to, ?array $comparePeriod): array
    {
        $chart = StatementChart::load($organizationId);
        $current = $this->figures($chart, $this->balances->totals($organizationId, $branchIds, $from, $to));
        $compare = $comparePeriod !== null ? $this->figures($chart, $this->balances->totals($organizationId, $branchIds, ...$comparePeriod)) : null;
        $rows = new StatementRows($compare !== null);

        $revenue = $rows->heads([G::REVENUE], $chart, $current, $compare);
        $costOfSales = $rows->heads([G::COST_OF_SALES], $chart, $current, $compare);
        $gross = StatementRows::difference($revenue, $costOfSales);
        $rows->result('gross_profit', ...$gross);
        $operating = $rows->heads([G::OPERATING_EXPENSES], $chart, $current, $compare);
        $operatingProfit = StatementRows::difference($gross, $operating);
        $rows->result('operating_profit', ...$operatingProfit);
        $otherIncome = $rows->heads([G::OTHER_INCOME], $chart, $current, $compare);
        $otherExpenses = $rows->heads([G::OTHER_EXPENSES], $chart, $current, $compare);
        $rows->grandTotal('net_profit', ...StatementRows::difference(StatementRows::sum([$operatingProfit, $otherIncome]), $otherExpenses));

        $upTo = $this->figures($chart, $this->balances->totals($organizationId, $branchIds, null, $to));
        $checks = [$this->suspense($chart, $upTo['own']), ...$this->postingChecks($organizationId)];

        return ['rows' => $rows->all(), 'checks' => $checks, 'fiscal_year_start' => $this->settings->fiscalYearStart($organizationId, $from)];
    }

    /**
     * @param  list<string>|null  $branchIds
     * @param  array{0: string, 1: string}|null  $comparePeriod  [from, to]
     * @return array{rows: list<array<string, mixed>>, checks: list<array<string, mixed>>, fiscal_year_start: string}
     */
    public function cashFlow(string $organizationId, ?array $branchIds, string $from, string $to, ?array $comparePeriod): array
    {
        $chart = StatementChart::load($organizationId);
        // Money accounts are the cash; income and expenses come in as the net profit.
        $others = StatementChart::without($chart, fn (object $a) => $a->is_money || in_array($a->type, [AccountType::INCOME, AccountType::EXPENSE], true));
        $current = $this->cashFigures($organizationId, $branchIds, $from, $to, $chart, $others);
        $compare = $comparePeriod !== null ? $this->cashFigures($organizationId, $branchIds, $comparePeriod[0], $comparePeriod[1], $chart, $others) : null;
        $pair = fn (string $key) => [$current[$key], $compare[$key] ?? null];
        $rows = new StatementRows($compare !== null);

        $rows->section('operating_activities');
        $rows->result('net_profit', ...$pair('profit'));
        $working = $rows->heads([G::CURRENT_ASSETS, G::CURRENT_LIABILITIES], $others, $current, $compare);
        $operating = StatementRows::sum([$pair('profit'), $working], $compare !== null);
        $rows->total('net_cash_operating', ...$operating);

        $rows->section('investing_activities');
        $investing = $rows->heads([G::NON_CURRENT_ASSETS], $others, $current, $compare);
        $rows->total('net_cash_investing', ...$investing);

        $rows->section('financing_activities');
        $financing = $rows->heads([G::EQUITY, G::NON_CURRENT_LIABILITIES], $others, $current, $compare);
        $rows->total('net_cash_financing', ...$financing);

        $change = StatementRows::sum([$operating, $investing, $financing], $compare !== null);
        $rows->result('net_change_in_cash', ...$change);
        $rows->result('opening_cash', ...$pair('opening_cash'));
        $rows->grandTotal('closing_cash', ...$pair('closing_cash'));

        // Always true while every journal balances.
        $difference = Decimal::sub(Decimal::sub($current['closing_cash'], $current['opening_cash'], 2), $change[0], 2);
        $upTo = $this->figures($chart, $this->balances->totals($organizationId, $branchIds, null, $to));
        $checks = [
            ['key' => 'balanced', 'ok' => Decimal::isZero($difference), 'difference' => $difference],
            $this->suspense($chart, $upTo['own']),
            ...$this->postingChecks($organizationId),
        ];

        return ['rows' => $rows->all(), 'checks' => $checks, 'fiscal_year_start' => $this->settings->fiscalYearStart($organizationId, $from)];
    }

    /**
     * @param  list<string>|null  $branchIds
     * @return array{rows: list<array<string, mixed>>, checks: list<array<string, mixed>>, fiscal_year_start: string}
     */
    public function trialBalance(string $organizationId, ?array $branchIds, string $from, string $to): array
    {
        $chart = StatementChart::load($organizationId);
        $before = CarbonImmutable::createFromFormat('!Y-m-d', $from)->subDay()->toDateString();
        $opening = $this->balances->totals($organizationId, $branchIds, null, $before);
        $period = $this->balances->totals($organizationId, $branchIds, $from, $to);

        // Per account [opening debit − credit, period debit, period credit], own then rolled up.
        $own = $rolled = $used = [];
        foreach ($chart as $id => $a) {
            $o = $opening[$id] ?? null;
            $p = $period[$id] ?? null;
            $own[$id] = [$o === null ? '0.00' : Decimal::sub($o['debit'], $o['credit'], 2), $p['debit'] ?? '0.00', $p['credit'] ?? '0.00'];
            $used[$id] = $o !== null || $p !== null;
        }
        $roll = function (string $id) use (&$roll, $chart, $own, &$rolled, &$used): void {
            $sum = $own[$id];
            foreach ($chart[$id]->children as $child) {
                $roll($child);
                $sum = array_map(fn (string $x, string $y) => Decimal::add($x, $y, 2), $sum, $rolled[$child]);
                $used[$id] = $used[$id] || $used[$child];
            }
            $rolled[$id] = $sum;
        };
        $roots = array_filter($chart, fn (object $a) => StatementChart::isRoot($chart, $a));
        foreach ($roots as $id => $a) {
            $roll($id);
        }

        $rows = [];
        $grand = array_fill_keys(self::TRIAL_COLUMNS, '0.00');
        foreach (self::TRIAL_HEADS as $type => $head) {
            $headRoots = array_filter($roots, fn (object $a) => $a->type === $type && $used[$a->id]);
            if ($headRoots === []) {
                continue;
            }
            $total = array_fill_keys(self::TRIAL_COLUMNS, '0.00');
            foreach ($headRoots as $a) {
                $total = self::addColumns($total, self::trialColumns($rolled[$a->id]));
            }
            $rows[] = self::trialRow("head:{$head}", 'head', $head, $total);
            $account = function (object $a, int $depth) use (&$account, &$rows, $chart, $rolled, $used): void {
                $rows[] = self::trialRow("account:{$a->id}", 'account', null, self::trialColumns($rolled[$a->id]), $depth, $a);
                foreach ($a->children as $child) {
                    if ($used[$child]) {
                        $account($chart[$child], $depth + 1);
                    }
                }
            };
            foreach ($headRoots as $a) {
                $account($a, 0);
            }
            $rows[] = self::trialRow("head_total:{$head}", 'head_total', $head, $total);
            $grand = self::addColumns($grand, $total);
        }
        $rows[] = self::trialRow('total', 'grand_total', 'total', $grand);

        $difference = Decimal::sub($grand['closing_debit'], $grand['closing_credit'], 2);
        $closing = array_map(fn (array $f) => Decimal::sub(Decimal::add($f[0], $f[1], 2), $f[2], 2), $own);
        $checks = [
            ['key' => 'balanced', 'ok' => Decimal::isZero($difference), 'difference' => $difference],
            $this->suspense($chart, $closing),
            ...$this->postingChecks($organizationId),
        ];

        return ['rows' => $rows, 'checks' => $checks, 'fiscal_year_start' => $this->settings->fiscalYearStart($organizationId, $from)];
    }

    /**
     * @param  array{0: string, 1: string, 2: string}  $figure  [opening net debit, debit, credit]
     * @return array<string, string>
     */
    private static function trialColumns(array $figure): array
    {
        [$opening, $debit, $credit] = $figure;
        $closing = Decimal::sub(Decimal::add($opening, $debit, 2), $credit, 2);
        $side = fn (string $net) => Decimal::isNegative($net) ? ['0.00', Decimal::negate($net, 2)] : [$net, '0.00'];

        return array_combine(self::TRIAL_COLUMNS, [...$side($opening), $debit, $credit, ...$side($closing)]);
    }

    /**
     * @param  array<string, string>  $a
     * @param  array<string, string>  $b
     * @return array<string, string>
     */
    private static function addColumns(array $a, array $b): array
    {
        foreach ($a as $key => $value) {
            $a[$key] = Decimal::add($value, $b[$key], 2);
        }

        return $a;
    }

    /**
     * @param  array<string, string>  $columns
     * @return array<string, mixed>
     */
    private static function trialRow(string $key, string $kind, ?string $labelKey, array $columns, int $depth = 0, ?object $account = null): array
    {
        $label = $account !== null ? $account->name : (self::LABELS[(string) $labelKey] ?? (string) $labelKey);

        return [
            'key' => $key,
            'kind' => $kind,
            'label_key' => $labelKey,
            'label' => $kind === 'head_total' ? 'Total '.mb_strtolower($label) : $label,
            'depth' => $depth,
            'account' => $account === null ? null : ['id' => $account->id, 'code' => $account->code, 'name' => $account->name, 'system_key' => $account->system_key],
            ...$columns,
        ];
    }

    /**
     * The period's cash effect of each non-money account (credit − debit, sub-accounts rolled up),
     * the net profit and the money accounts' balance before and at the end of the period.
     *
     * @param  list<string>|null  $branchIds
     * @param  array<string, object>  $chart
     * @param  array<string, object>  $others
     * @return array{own: array<string, string>, rolled: array<string, string>, used: array<string, bool>, profit: string, opening_cash: string, closing_cash: string}
     */
    private function cashFigures(string $organizationId, ?array $branchIds, string $from, string $to, array $chart, array $others): array
    {
        $period = $this->balances->totals($organizationId, $branchIds, $from, $to);
        $before = CarbonImmutable::createFromFormat('!Y-m-d', $from)->subDay()->toDateString();
        $cash = function (array $totals) use ($chart): string {
            $sum = '0.00';
            foreach ($totals as $id => $t) {
                if ($chart[$id]->is_money ?? false) {
                    $sum = Decimal::add($sum, Decimal::sub($t['debit'], $t['credit'], 2), 2);
                }
            }

            return $sum;
        };

        return $this->figures($others, $period, cashEffect: true) + [
            'profit' => $this->profit($chart, $period),
            'opening_cash' => $cash($this->balances->totals($organizationId, $branchIds, null, $before)),
            'closing_cash' => $cash($this->balances->totals($organizationId, $branchIds, null, $to)),
        ];
    }

    /**
     * Per account: its own balance (or, with $cashEffect, its credit − debit movement), with
     * sub-accounts rolled up, and whether it (or a sub-account) has lines.
     *
     * @param  array<string, object>  $chart
     * @param  array<string, array{debit: string, credit: string}>  $totals
     * @return array{own: array<string, string>, rolled: array<string, string>, used: array<string, bool>}
     */
    private function figures(array $chart, array $totals, bool $cashEffect = false): array
    {
        $own = $rolled = $used = [];
        foreach ($chart as $id => $a) {
            $t = $totals[$id] ?? null;
            $own[$id] = match (true) {
                $t === null => '0.00',
                $cashEffect => Decimal::sub($t['credit'], $t['debit'], 2),
                default => AccountBalances::balance($a->type, $t['debit'], $t['credit']),
            };
        }
        $roll = function (string $id) use (&$roll, $chart, $own, $totals, &$rolled, &$used): void {
            $sum = $own[$id];
            $any = isset($totals[$id]);
            foreach ($chart[$id]->children as $child) {
                $roll($child);
                $sum = Decimal::add($sum, $rolled[$child], 2);
                $any = $any || $used[$child];
            }
            $rolled[$id] = $sum;
            $used[$id] = $any;
        };
        foreach ($chart as $id => $a) {
            if ($a->parent_id === null || ! isset($chart[$a->parent_id])) {
                $roll($id);
            }
        }

        return ['own' => $own, 'rolled' => $rolled, 'used' => $used];
    }

    /**
     * Balances as of a day plus the profit not closed into equity: income − expenses before the
     * fiscal year (there are no closing entries) and of the fiscal year so far.
     *
     * @param  list<string>|null  $branchIds
     * @param  array<string, object>  $chart
     * @return array{own: array<string, string>, rolled: array<string, string>, used: array<string, bool>, earlier_profit: string, current_year_profit: string}
     */
    private function positionFigures(string $organizationId, ?array $branchIds, string $asOf, array $chart): array
    {
        $figures = $this->figures($chart, $this->balances->totals($organizationId, $branchIds, null, $asOf));
        $fiscalStart = $this->settings->fiscalYearStart($organizationId, $asOf);
        $current = $this->profit($chart, $this->balances->totals($organizationId, $branchIds, $fiscalStart, $asOf));
        $before = CarbonImmutable::createFromFormat('!Y-m-d', $fiscalStart)->subDay()->toDateString();
        $earlier = $this->profit($chart, $this->balances->totals($organizationId, $branchIds, null, $before));

        return $figures + ['earlier_profit' => $earlier, 'current_year_profit' => $current];
    }

    /**
     * @param  array<string, object>  $chart
     * @param  array<string, array{debit: string, credit: string}>  $totals
     */
    private function profit(array $chart, array $totals): string
    {
        $profit = '0.00';
        foreach ($totals as $id => $t) {
            $type = $chart[$id]->type ?? null;
            if ($type === AccountType::INCOME || $type === AccountType::EXPENSE) {
                $profit = Decimal::add($profit, Decimal::sub($t['credit'], $t['debit'], 2), 2);
            }
        }

        return $profit;
    }

    /**
     * Asset and liability accounts whose own balance is on the other side (a negative cash
     * balance, a supplier overpaid…), at most 20.
     *
     * @param  array<string, object>  $chart
     * @param  array<string, string>  $own
     * @return array<string, mixed>
     */
    private function wrongSide(array $chart, array $own): array
    {
        $accounts = [];
        foreach ($chart as $id => $a) {
            if (in_array($a->type, [AccountType::ASSET, AccountType::LIABILITY], true) && ! in_array($a->system_key, self::EITHER_SIDE, true) && Decimal::isNegative($own[$id])) {
                $accounts[] = ['id' => $id, 'code' => $a->code, 'name' => $a->name, 'system_key' => $a->system_key, 'amount' => $own[$id]];
            }
        }

        return ['key' => 'wrong_side', 'ok' => $accounts === [], 'count' => count($accounts), 'accounts' => array_slice($accounts, 0, 20)];
    }

    /**
     * @param  array<string, object>  $chart
     * @param  array<string, string>  $own
     * @return array<string, mixed>
     */
    private function suspense(array $chart, array $own): array
    {
        $amount = '0.00';
        $accountId = null;
        foreach ($chart as $id => $a) {
            if ($a->system_key === SystemAccount::SUSPENSE) {
                $amount = $own[$id];
                $accountId = $id;
            }
        }

        return ['key' => 'suspense', 'ok' => Decimal::isZero($amount), 'amount' => $amount, 'account_id' => $accountId];
    }

    /**
     * Documents whose journal failed to post, and whether automatic posting is on.
     *
     * @return list<array<string, mixed>>
     */
    public function postingChecks(string $organizationId): array
    {
        $failed = DB::table('accounting_posting_failures')->where('organization_id', $organizationId)->count();

        return [
            ['key' => 'unposted', 'ok' => $failed === 0, 'count' => $failed],
            ['key' => 'posting_enabled', 'ok' => $this->settings->postingEnabled($organizationId)],
        ];
    }
}
