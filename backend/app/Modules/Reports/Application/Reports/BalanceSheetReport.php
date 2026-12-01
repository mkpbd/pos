<?php

namespace App\Modules\Reports\Application\Reports;

use App\Modules\Reports\Application\Contracts\Report;
use App\Modules\Reports\Application\ReportContext;
use App\Modules\Reports\Application\ReportResult;
use App\Modules\Reports\Application\Support\JournalBalances;
use App\Modules\Reports\Domain\ColumnType;
use App\Modules\Reports\Domain\ReportColumn;
use App\Modules\Reports\Domain\ReportDefinition;
use App\Modules\Reports\Domain\ReportGroup;
use App\Modules\Reports\Domain\ReportParam;
use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * ACC1: balance sheet as of a day, from the journals. Statement lines in order:
 *
 *   Assets            each asset account          = Total assets
 *   Liabilities       each liability account      = Total liabilities
 *   Equity            each equity account,
 *                     Profit of earlier years     (income − expenses before the fiscal year start; there are no closing entries)
 *                     Current-year profit         (income − expenses from the fiscal year start to as_of)
 *                                                 = Total equity
 *   = Total liabilities and equity                (equals total assets: meta.balanced)
 *
 * Needs `accounting.view`.
 */
class BalanceSheetReport implements Report
{
    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'balance_sheet',
            title: 'Balance sheet',
            description: 'Assets, liabilities and equity as of a day, from the journals, with the current fiscal year\'s profit under equity; assets = liabilities + equity.',
            group: ReportGroup::Finance,
            permission: 'accounting.view',
            params: [TrialBalanceReport::asOf(), ReportParam::branch()],
            columns: [
                ReportColumn::text('code', 'Code', sortable: false),
                ReportColumn::text('label', 'Line', sortable: false),
                new ReportColumn('amount', 'Amount', ColumnType::Money, sortable: false),
            ],
            defaultSort: null,
            totals: false,
            paginated: false,
        );
    }

    public function run(ReportContext $context): ReportResult
    {
        $asOf = (string) ($context->param('as_of') ?? $context->today());
        $fiscalStart = JournalBalances::fiscalYearStart($context->organizationId, $asOf);
        $accounts = JournalBalances::accounts($context, null, $asOf);
        // The fiscal year so far (a shorter range than everything before it); earlier years are the rest.
        $currentYear = JournalBalances::profit(JournalBalances::accounts($context, $fiscalStart, $asOf));
        $earlier = Decimal::sub(JournalBalances::profit($accounts), $currentYear, 2);

        $rows = [];
        $line = fn (string $key, string $label, string $section, string $kind, ?string $amount, int $level = 0, ?string $code = null) => compact('key', 'label', 'section', 'kind', 'amount', 'level', 'code');
        $totals = [];
        foreach (['asset' => 'Assets', 'liability' => 'Liabilities', 'equity' => 'Equity'] as $type => $title) {
            $rows[] = $line($type, $title, $type, 'heading', null);
            $total = '0.00';
            foreach ($accounts as $a) {
                if ($a->type !== $type) {
                    continue;
                }
                $balance = JournalBalances::balance($a);
                if (Decimal::isZero($balance)) {
                    continue;
                }
                $rows[] = $line("account:{$a->id}", $a->name, $type, 'line', $balance, 1, $a->code);
                $total = Decimal::add($total, $balance, 2);
            }
            if ($type === 'equity') {
                $rows[] = $line('earlier_profit', 'Profit of earlier years', $type, 'line', $earlier, 1);
                $rows[] = $line('current_year_profit', 'Current-year profit', $type, 'line', $currentYear, 1);
                $total = Decimal::add($total, Decimal::add($earlier, $currentYear, 2), 2);
            }
            $rows[] = $line("total_{$type}", 'Total '.mb_strtolower($title), $type, 'subtotal', $total);
            $totals[$type] = $total;
        }

        $liabilitiesAndEquity = Decimal::add($totals['liability'], $totals['equity'], 2);
        $rows[] = $line('total_liabilities_and_equity', 'Total liabilities and equity', 'result', 'total', $liabilitiesAndEquity);

        return ReportResult::rows($rows, null, meta: [
            'as_of' => $asOf,
            'fiscal_year_start' => $fiscalStart,
            'balanced' => Decimal::compare($totals['asset'], $liabilitiesAndEquity) === 0,
            'summary' => [
                'total_assets' => $totals['asset'],
                'total_liabilities' => $totals['liability'],
                'total_equity' => $totals['equity'],
                'total_liabilities_and_equity' => $liabilitiesAndEquity,
                'current_year_profit' => $currentYear,
            ],
        ]);
    }
}
