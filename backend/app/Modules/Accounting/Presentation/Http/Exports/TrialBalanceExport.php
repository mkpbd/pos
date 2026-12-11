<?php

namespace App\Modules\Accounting\Presentation\Http\Exports;

use App\Modules\Accounting\Application\Statements\FinancialStatements;
use App\Modules\Shared\Application\Export\ExportColumn;
use App\Modules\Shared\Infrastructure\Http\Exports\FilterSummary;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExport;
use Illuminate\Http\Request;

/**
 * ACC3c: GET /accounting/statements/trial_balance?export=xlsx|csv|pdf — the trial balance at the
 * requested view level (summary: heads and total; standard: + top-level accounts; detailed:
 * + sub-accounts), zero accounts left out with `hide_zero=1`.
 */
class TrialBalanceExport extends ListExport
{
    private string $title = '';

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    public function rows(string $title, array $rows, string $level, bool $hideZero): array
    {
        $this->title = $title;
        $out = [];
        foreach ($rows as $row) {
            if (! self::shown($row, $level, $hideZero)) {
                continue;
            }
            $label = $row['kind'] === 'account' ? trim(($row['account']['code'] ?? '').' '.$row['label']) : $row['label'];
            // Above its accounts a head is a title; its total row follows them.
            $blank = $row['kind'] === 'head' && $level !== 'summary';
            $out[] = ['particulars' => str_repeat('    ', ($row['kind'] === 'account' ? 1 : 0) + (int) $row['depth']).$label]
                + array_map(fn (string $c) => $blank ? null : $row[$c], array_combine(FinancialStatements::TRIAL_COLUMNS, FinancialStatements::TRIAL_COLUMNS));
        }

        return $out;
    }

    /** @param array<string, mixed> $row */
    public static function shown(array $row, string $level, bool $hideZero): bool
    {
        if ($level === 'summary') {
            return in_array($row['kind'], ['head', 'grand_total'], true);
        }
        if ($row['kind'] !== 'account') {
            return true;
        }
        if ($level === 'standard' && $row['depth'] > 0) {
            return false;
        }

        $zero = array_filter(FinancialStatements::TRIAL_COLUMNS, fn (string $c) => preg_match('/^-?0+(\.0+)?$/', (string) $row[$c]) === 1);

        return ! ($hideZero && count($zero) === count(FinancialStatements::TRIAL_COLUMNS));
    }

    public function name(): string
    {
        return 'trial-balance';
    }

    public function title(): string
    {
        return $this->title;
    }

    public function columns(): array
    {
        return [
            ExportColumn::text('particulars', 'Particulars'),
            ExportColumn::money('opening_debit', 'Opening debit'),
            ExportColumn::money('opening_credit', 'Opening credit'),
            ExportColumn::money('debit', 'Debit'),
            ExportColumn::money('credit', 'Credit'),
            ExportColumn::money('closing_debit', 'Closing debit'),
            ExportColumn::money('closing_credit', 'Closing credit'),
        ];
    }

    public function filters(Request $request): array
    {
        return FilterSummary::of($request)->dates('date_from', 'date_to')->add('View', (string) $request->query('level', 'standard'))->all();
    }
}
