<?php

namespace App\Modules\Customers\Application\Queries;

use App\Modules\Customers\Application\Contracts\CustomerListFigures;
use App\Modules\Customers\Infrastructure\Models\Customer;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Container\Container;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;

/**
 * CU1: the customer list with its figures — `due` (opening balance + dues from sales), CT1:
 * `overdue` (owed past its pay-by date) and `pay_by` (the earliest one still open),
 * `total_spent` (shop + online), `orders_count` (shop sales + web orders), `last_purchase_at`
 * and `has_online_account` — taken from the modules that own them (CustomerListFigures).
 *
 * The figures are computed in a derived table named `customers`, so the list can filter and
 * sort by them like plain columns, and archived customers, search and the tenant scope work as
 * on the plain list.
 */
class CustomerList
{
    /** Sorts on figures; nulls (never bought) go last either way. */
    public const FIGURE_SORTS = ['due', 'overdue', 'total_spent', 'orders_count', 'last_purchase_at'];

    public function __construct(private readonly Container $container) {}

    /**
     * @param  array{customer_group_id?: string, is_active?: bool, archived?: bool, ids?: list<string>, joined_from?: string, joined_to?: string, timezone?: string}  $filters
     * @return Builder<Customer>
     */
    public function plain(array $filters): Builder
    {
        $query = Customer::query()->with('group');
        $this->applyBasics($query, $filters, 'customers');

        return $query->when($filters['archived'] ?? false, fn (Builder $q) => $q->onlyTrashed());
    }

    /**
     * @param  array<string, mixed>  $filters  as plain(), plus due (bool), overdue (bool), inactive_days (int), online_account (bool), tier (int)
     * @return Builder<Customer>
     */
    public function withFigures(array $filters): Builder
    {
        /** @var list<CustomerListFigures> $providers */
        $providers = iterator_to_array($this->container->tagged(CustomerListFigures::TAG), false);
        $parts = [];
        foreach ($providers as $provider) {
            $parts += $provider->columns();
        }

        // Archived customers are chosen outside, by the soft-delete scope on the derived table.
        $inner = Customer::query()->withTrashed()->select('customers.*');
        $bindings = [];
        $part = function (string $name) use ($parts, &$bindings): string {
            if (! isset($parts[$name])) {
                return 'NULL';
            }
            /** @var QueryBuilder $q */
            $q = $parts[$name];
            array_push($bindings, ...$q->getBindings());

            return '('.$q->toSql().')';
        };
        $columns = [
            'due' => 'customers.opening_balance + coalesce('.$part('sales_due').', 0)',
            'overdue' => 'coalesce('.$part('sales_overdue').', 0)',
            'pay_by' => $part('sales_pay_by'),
            'total_spent' => 'coalesce('.$part('shop_spent').', 0) + coalesce('.$part('online_spent').', 0)',
            'orders_count' => 'coalesce('.$part('shop_count').', 0) + coalesce('.$part('online_count').', 0)',
            'last_purchase_at' => 'greatest('.$part('shop_last_at').', '.$part('online_last_at').')',
            'has_online_account' => 'coalesce('.$part('has_online_account').', false)',
        ];
        $inner->selectRaw(implode(', ', array_map(fn (string $sql, string $name) => "{$sql} as {$name}", $columns, array_keys($columns))), $bindings);
        $this->applyBasics($inner, $filters, 'customers');
        foreach ($providers as $provider) {
            $provider->filter($inner, $filters);
        }

        $query = Customer::query()->fromSub($inner, 'customers')->select('customers.*')->with('group');
        $query->when($filters['archived'] ?? false, fn (Builder $q) => $q->onlyTrashed());
        if ($filters['due'] ?? false) {
            $query->where('customers.due', '>', 0);
        }
        if ($filters['overdue'] ?? false) {
            $query->where('customers.overdue', '>', 0);
        }
        if (isset($filters['inactive_days'])) {
            $since = CarbonImmutable::now()->subDays((int) $filters['inactive_days']);
            $query->whereRaw('coalesce(customers.last_purchase_at, customers.created_at) < ?', [$since]);
        }
        if (isset($filters['online_account'])) {
            $query->where('customers.has_online_account', (bool) $filters['online_account']);
        }

        return $query;
    }

    /**
     * Sorts by a figure, newest / largest first with `-`; nulls last; ties by name.
     *
     * @param  Builder<Customer>  $query
     */
    public static function sortByFigure(Builder $query, string $sort): void
    {
        $column = ltrim($sort, '-');
        $direction = str_starts_with($sort, '-') ? 'desc' : 'asc';
        $query->orderByRaw("customers.{$column} {$direction} nulls last")->orderBy('customers.name')->orderBy('customers.id');
    }

    /**
     * @param  Builder<Customer>  $query
     * @param  array<string, mixed>  $filters
     */
    private function applyBasics(Builder $query, array $filters, string $table): void
    {
        $timezone = is_string($filters['timezone'] ?? null) ? $filters['timezone'] : config('app.timezone');
        $query
            ->when($filters['customer_group_id'] ?? null, fn (Builder $q, string $id) => $q->where("{$table}.customer_group_id", $id))
            ->when(array_key_exists('is_active', $filters), fn (Builder $q) => $q->where("{$table}.is_active", (bool) $filters['is_active']))
            ->when($filters['ids'] ?? null, fn (Builder $q, array $ids) => $q->whereIn("{$table}.id", $ids))
            ->when($filters['joined_from'] ?? null, fn (Builder $q, string $from) => $q->where("{$table}.created_at", '>=', CarbonImmutable::parse($from, $timezone)->startOfDay()))
            ->when($filters['joined_to'] ?? null, fn (Builder $q, string $to) => $q->where("{$table}.created_at", '<', CarbonImmutable::parse($to, $timezone)->addDay()->startOfDay()));
    }
}
