<?php

namespace App\Modules\Accounting\Presentation\Http\Exports;

use App\Modules\Shared\Application\Export\ExportColumn;
use App\Modules\Shared\Infrastructure\Http\Exports\FilterSummary;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExport;
use Illuminate\Http\Request;

/**
 * ACC3b: GET /accounting/statements/{statement}?export=xlsx|csv|pdf — the statement's rows at the
 * requested view level (`level=summary|standard|detailed`, default standard), zero accounts left
 * out with `hide_zero=1`. Sub-accounts are indented in the Particulars column.
 */
class StatementExport extends ListExport
{
    private string $title = '';

    private bool $comparing = false;

    /** Kinds shown at each level (detailed adds sub-accounts, i.e. account rows with depth ≥ 1). */
    private const SUMMARY = ['section', 'head', 'total', 'result', 'grand_total'];

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    public function rows(string $title, array $rows, string $level, bool $hideZero, bool $comparing): array
    {
        $this->title = $title;
        $this->comparing = $comparing;
        $out = [];
        foreach ($rows as $row) {
            if (! self::shown($row, $level, $hideZero)) {
                continue;
            }
            $label = $row['kind'] === 'account' ? trim(($row['account']['code'] ?? '').' '.$row['label']) : $row['label'];
            // Above its accounts a head is a title; its total row follows them.
            $title = $row['kind'] === 'head' && $level !== 'summary';
            if ($title) {
                $row = ['amount' => null, 'compare_amount' => null, 'change' => null, 'change_percent' => null] + $row;
            }
            $out[] = [
                'particulars' => str_repeat('    ', ($row['kind'] === 'account' || $row['kind'] === 'line' ? 1 : 0) + (int) $row['depth']).($row['kind'] === 'section' ? mb_strtoupper($label) : $label),
                'amount' => $row['amount'],
                'compare_amount' => $row['compare_amount'],
                'change' => $row['change'],
                'change_percent' => $row['change_percent'] === null ? null : $row['change_percent'].' %',
            ];
        }

        return $out;
    }

    /** @param array<string, mixed> $row */
    public static function shown(array $row, string $level, bool $hideZero): bool
    {
        $kind = $row['kind'];
        if ($level === 'summary') {
            return in_array($kind, self::SUMMARY, true);
        }
        if ($kind === 'account') {
            if ($level === 'standard' && $row['depth'] > 0) {
                return false;
            }
            $zero = fn (?string $v) => $v === null || preg_match('/^-?0+(\.0+)?$/', $v) === 1;

            return ! ($hideZero && $zero($row['amount']) && $zero($row['compare_amount']));
        }

        return true;
    }

    public function name(): string
    {
        return 'financial-statement';
    }

    public function title(): string
    {
        return $this->title;
    }

    public function columns(): array
    {
        return [
            ExportColumn::text('particulars', 'Particulars'),
            ExportColumn::money('amount', 'Amount'),
            ...($this->comparing ? [
                ExportColumn::money('compare_amount', 'Comparison'),
                ExportColumn::money('change', 'Change'),
                ExportColumn::text('change_percent', 'Change %'),
            ] : []),
        ];
    }

    public function filters(Request $request): array
    {
        return FilterSummary::of($request)->add('View', (string) $request->query('level', 'standard'))->all();
    }
}
