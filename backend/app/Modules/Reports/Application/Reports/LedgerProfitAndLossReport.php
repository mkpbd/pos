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
 * ACC1: profit and loss from the journals (the books' view; `profit_and_loss` reads the source
 * documents). Statement lines: each income account (credit − debit; sales returns show
 * negative) = Total income; each expense account (debit − credit) = Total expenses; = Net profit.
 * Needs `accounting.view`.
 */
class LedgerProfitAndLossReport implements Report
{
    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'ledger_pnl',
            title: 'Profit and loss (ledger)',
            description: 'Income and expenses by account for a period, from the journals, and the net profit.',
            group: ReportGroup::Finance,
            permission: 'accounting.view',
            params: [ReportParam::dateFrom(), ReportParam::dateTo(), ReportParam::branch()],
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
        $accounts = JournalBalances::accounts($context, $context->from(), $context->to());
        $line = fn (string $key, string $label, string $section, string $kind, ?string $amount, int $level = 0, ?string $code = null) => compact('key', 'label', 'section', 'kind', 'amount', 'level', 'code');

        $rows = [];
        $totals = [];
        foreach (['income' => 'Income', 'expense' => 'Expenses'] as $type => $title) {
            $rows[] = $line($type, $title, $type, 'heading', null);
            $total = '0.00';
            foreach ($accounts as $a) {
                if ($a->type !== $type) {
                    continue;
                }
                $amount = JournalBalances::balance($a);
                if (Decimal::isZero($amount)) {
                    continue;
                }
                $rows[] = $line("account:{$a->id}", $a->name, $type, 'line', $amount, 1, $a->code);
                $total = Decimal::add($total, $amount, 2);
            }
            $rows[] = $line("total_{$type}", 'Total '.mb_strtolower($title), $type, 'subtotal', $total);
            $totals[$type] = $total;
        }

        $net = Decimal::sub($totals['income'], $totals['expense'], 2);
        $rows[] = $line('net_profit', 'Net profit', 'result', 'total', $net);

        return ReportResult::rows($rows, null, meta: [
            'summary' => ['total_income' => $totals['income'], 'total_expenses' => $totals['expense'], 'net_profit' => $net],
        ]);
    }
}
