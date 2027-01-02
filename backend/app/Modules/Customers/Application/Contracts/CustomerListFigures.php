<?php

namespace App\Modules\Customers\Application\Contracts;

use App\Modules\Customers\Infrastructure\Models\Customer;
use Illuminate\Contracts\Database\Query\Builder as QueryBuilder;
use Illuminate\Database\Eloquent\Builder;

/**
 * CU1: a module's figures for the customer list — what each customer owes, spent and last
 * bought — as scalar subqueries correlated on `customers.id`, so the list can show, sort and
 * filter by them in one query. Customers depends on no module for them: each owner tags its
 * implementation with TAG in its service provider.
 *
 * Figure names the list combines: `sales_due`, `sales_overdue`, `sales_pay_by`, `shop_spent`, `shop_count`, `shop_last_at`
 * (Sales); `online_spent`, `online_count`, `online_last_at` (Orders); `has_online_account`
 * (CustomerAccounts). A module that is not there simply adds nothing (0 / none).
 */
interface CustomerListFigures
{
    public const TAG = 'customers.list_figures';

    /**
     * Each subquery returns one value per customer and keeps its own tenant scope.
     *
     * @return array<string, QueryBuilder>
     */
    public function columns(): array;

    /**
     * Narrows the customer list (a query on `customers`) by this module's own filters, already
     * validated by the list: `tier` (Loyalty). Others do nothing.
     *
     * @param  Builder<Customer>  $customers
     * @param  array<string, mixed>  $filters
     */
    public function filter(Builder $customers, array $filters): void;
}
