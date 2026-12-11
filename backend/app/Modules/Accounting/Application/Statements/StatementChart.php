<?php

namespace App\Modules\Accounting\Application\Statements;

use App\Modules\Accounting\Domain\StatementGroup;
use Illuminate\Support\Facades\DB;

/**
 * ACC3b/c: the organization's chart for the financial reports, in code order — each account
 * with its statement group (its top-level account's), whether it holds money, and its
 * children's ids.
 */
final class StatementChart
{
    /**
     * @return array<string, object{id: string, code: string, name: string, type: string, parent_id: ?string, system_key: ?string, is_money: bool, group: string, children: list<string>}>
     */
    public static function load(string $organizationId): array
    {
        $accounts = DB::table('accounts')->where('organization_id', $organizationId)->orderBy('code')
            ->get(['id', 'code', 'name', 'type', 'parent_id', 'system_key', 'statement_group', 'is_money'])->keyBy('id')->all();
        $chart = [];
        foreach ($accounts as $id => $a) {
            $root = $a;
            for ($hops = 0; $root->parent_id !== null && isset($accounts[$root->parent_id]) && $hops < 20; $hops++) {
                $root = $accounts[$root->parent_id];
            }
            $chart[(string) $id] = (object) [
                'id' => (string) $id, 'code' => $a->code, 'name' => $a->name, 'type' => $a->type,
                'parent_id' => $a->parent_id !== null ? (string) $a->parent_id : null, 'system_key' => $a->system_key,
                'is_money' => (bool) $a->is_money,
                'group' => StatementGroup::effective($root->type, $root->system_key, $root->statement_group), 'children' => [],
            ];
        }
        foreach ($chart as $id => $a) {
            if ($a->parent_id !== null && isset($chart[$a->parent_id])) {
                $chart[$a->parent_id]->children[] = $id;
            }
        }

        return $chart;
    }

    /**
     * The chart without the given accounts (their sub-accounts become top-level).
     *
     * @param  array<string, object>  $chart
     * @param  callable(object): bool  $drop
     * @return array<string, object>
     */
    public static function without(array $chart, callable $drop): array
    {
        $kept = [];
        foreach ($chart as $id => $a) {
            if (! $drop($a)) {
                $kept[$id] = clone $a;
            }
        }
        foreach ($kept as $a) {
            $a->children = array_values(array_filter($a->children, fn (string $child) => isset($kept[$child])));
        }

        return $kept;
    }

    /**
     * An account and all its sub-accounts.
     *
     * @param  array<string, object>  $chart
     * @return list<string>
     */
    public static function withDescendants(array $chart, string $id): array
    {
        $ids = [$id];
        foreach ($chart[$id]->children ?? [] as $child) {
            array_push($ids, ...self::withDescendants($chart, $child));
        }

        return $ids;
    }

    /** Top-level in the (possibly filtered) chart. */
    public static function isRoot(array $chart, object $a): bool
    {
        return $a->parent_id === null || ! isset($chart[$a->parent_id]);
    }
}
