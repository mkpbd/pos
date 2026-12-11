<?php

namespace App\Modules\Accounting\Application\Statements;

use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * ACC3b: builds the rows of a financial statement (see FinancialStatements). A figure is a pair
 * [current amount, comparison amount|null].
 *
 * Row: {key, kind: section|head|account|line|head_total|total|result|grand_total, label_key,
 * label (English), depth, account: {id, code, name, system_key}|null, amount, compare_amount,
 * change, change_percent}. A head row carries its head's total (for the summary level); its
 * head_total row repeats it under the accounts.
 */
final class StatementRows
{
    /** @var list<array<string, mixed>> */
    private array $rows = [];

    public function __construct(private readonly bool $comparing) {}

    /** @return list<array<string, mixed>> */
    public function all(): array
    {
        return $this->rows;
    }

    public function section(string $key): void
    {
        $this->rows[] = $this->row("section:{$key}", 'section', $key, null, null);
    }

    public function total(string $key, string $amount, ?string $compare): void
    {
        $this->rows[] = $this->row($key, 'total', $key, $amount, $compare);
    }

    public function result(string $key, string $amount, ?string $compare): void
    {
        $this->rows[] = $this->row($key, 'result', $key, $amount, $compare);
    }

    public function grandTotal(string $key, string $amount, ?string $compare): void
    {
        $this->rows[] = $this->row($key, 'grand_total', $key, $amount, $compare);
    }

    /**
     * Each statement group with accounts (in either period): its head row, its account tree,
     * the extra lines (non-zero in either period) and its total row.
     *
     * @param  list<string>  $groups
     * @param  array<string, object>  $chart
     * @param  array{rolled: array<string, string>, used: array<string, bool>}  $current
     * @param  array{rolled: array<string, string>, used: array<string, bool>}|null  $compare
     * @param  list<array{0: string, 1: string, 2: ?string}>  $extra  [key, amount, compare amount]
     * @return array{0: string, 1: ?string} the groups' total
     */
    public function heads(array $groups, array $chart, array $current, ?array $compare, array $extra = []): array
    {
        $used = fn (string $id) => ($current['used'][$id] ?? false) || ($compare['used'][$id] ?? false);
        $total = ['0.00', $compare !== null ? '0.00' : null];

        foreach ($groups as $group) {
            $roots = array_values(array_filter($chart, fn (object $a) => $a->group === $group && ($a->parent_id === null || ! isset($chart[$a->parent_id])) && $used($a->id)));
            $lines = array_values(array_filter($extra, fn (array $e) => ! Decimal::isZero($e[1]) || ($e[2] !== null && ! Decimal::isZero($e[2]))));
            if ($roots === [] && $lines === []) {
                continue;
            }

            $head = self::sum([
                ...array_map(fn (object $a) => [$current['rolled'][$a->id], $compare !== null ? $compare['rolled'][$a->id] : null], $roots),
                ...array_map(fn (array $e) => [$e[1], $compare !== null ? ($e[2] ?? '0.00') : null], $lines),
            ], $compare !== null);

            $this->rows[] = $this->row("head:{$group}", 'head', $group, ...$head);
            $account = function (object $a, int $depth) use (&$account, $chart, $current, $compare, $used): void {
                $this->rows[] = $this->row("account:{$a->id}", 'account', null, $current['rolled'][$a->id], $compare !== null ? $compare['rolled'][$a->id] : null, $depth, [
                    'id' => $a->id, 'code' => $a->code, 'name' => $a->name, 'system_key' => $a->system_key,
                ], $a->name);
                foreach ($a->children as $child) {
                    if ($used($child)) {
                        $account($chart[$child], $depth + 1);
                    }
                }
            };
            foreach ($roots as $root) {
                $account($root, 0);
            }
            foreach ($lines as [$key, $amount, $compareAmount]) {
                $this->rows[] = $this->row("line:{$key}", 'line', $key, $amount, $compare !== null ? ($compareAmount ?? '0.00') : null);
            }
            $this->rows[] = $this->row("head_total:{$group}", 'head_total', $group, ...$head);
            $total = self::sum([$total, $head], $compare !== null);
        }

        return $total;
    }

    /**
     * @param  list<array{0: string, 1: ?string}>  $figures
     * @return array{0: string, 1: ?string}
     */
    public static function sum(array $figures, ?bool $comparing = null): array
    {
        $comparing ??= $figures !== [] && $figures[0][1] !== null;
        $amount = '0.00';
        $compare = $comparing ? '0.00' : null;
        foreach ($figures as [$a, $c]) {
            $amount = Decimal::add($amount, $a, 2);
            if ($compare !== null) {
                $compare = Decimal::add($compare, $c ?? '0.00', 2);
            }
        }

        return [$amount, $compare];
    }

    /**
     * @param  array{0: string, 1: ?string}  $a
     * @param  array{0: string, 1: ?string}  $b
     * @return array{0: string, 1: ?string} a − b
     */
    public static function difference(array $a, array $b): array
    {
        return [Decimal::sub($a[0], $b[0], 2), $a[1] === null ? null : Decimal::sub($a[1], $b[1] ?? '0.00', 2)];
    }

    /**
     * @param  array{id: string, code: string, name: string, system_key: ?string}|null  $account
     * @return array<string, mixed>
     */
    private function row(string $key, string $kind, ?string $labelKey, ?string $amount, ?string $compare, int $depth = 0, ?array $account = null, ?string $label = null): array
    {
        $comparing = $this->comparing && $amount !== null;
        $change = $comparing ? Decimal::sub($amount, $compare ?? '0.00', 2) : null;
        $percent = null;
        if ($change !== null && $compare !== null && ! Decimal::isZero($compare)) {
            $base = Decimal::isNegative($compare) ? Decimal::negate($compare, 2) : $compare;
            $percent = Decimal::round(Decimal::div(Decimal::mul($change, '100', 4), $base, 6), 1);
        }

        return [
            'key' => $key,
            'kind' => $kind,
            'label_key' => $labelKey,
            'label' => $label ?? self::label($kind, (string) $labelKey),
            'depth' => $depth,
            'account' => $account,
            'amount' => $amount,
            'compare_amount' => $comparing ? ($compare ?? '0.00') : null,
            'change' => $change,
            'change_percent' => $percent,
        ];
    }

    private static function label(string $kind, string $key): string
    {
        $label = FinancialStatements::LABELS[$key] ?? $key;

        return $kind === 'head_total' ? 'Total '.mb_strtolower($label) : $label;
    }
}
