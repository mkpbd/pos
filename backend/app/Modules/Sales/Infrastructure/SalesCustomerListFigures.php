<?php

namespace App\Modules\Sales\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerListFigures;
use App\Modules\Sales\Application\Services\CustomerDebts;
use App\Modules\Sales\Application\Services\CustomerOverdue;
use App\Modules\Sales\Domain\ReturnStatus;
use App\Modules\Sales\Domain\SaleStatus;
use App\Modules\Sales\Infrastructure\Models\CustomerPayment;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Sales\Infrastructure\Models\SaleReturn;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Support\Facades\DB;

/**
 * CU1: shop figures of the customer list. `sales_due` is CustomerCredit::dues() as a subquery
 * (completed sales' dues − returns credited against them − payments received; the opening
 * balance is added by the list; CT3: plus the debts of other modules); `shop_spent` = completed sales − completed returns;
 * `shop_count` and `shop_last_at` count completed sales only. CT1: `sales_overdue` and
 * `sales_pay_by` come from CustomerOverdue.
 */
class SalesCustomerListFigures implements CustomerListFigures
{
    public function __construct(
        private readonly CustomerOverdue $overdue,
        private readonly CustomerDebts $debts,
    ) {}

    public function columns(): array
    {
        $completed = fn () => Sale::query()->whereColumn('sales.customer_id', 'customers.id')->where('sales.status', SaleStatus::Completed->value);
        $returns = fn () => SaleReturn::query()->whereColumn('sale_returns.customer_id', 'customers.id')->where('sale_returns.status', ReturnStatus::Completed->value);

        $due = $completed()->selectRaw('coalesce(sum(sales.due_total), 0)')->toBase();
        $credited = $returns()->selectRaw('coalesce(sum(sale_returns.credited_total), 0)')->toBase();
        $paid = CustomerPayment::query()->notVoided()->whereColumn('customer_payments.customer_id', 'customers.id')->selectRaw('coalesce(sum(customer_payments.amount), 0)')->toBase();
        // Subtracted below like the rest, hence negative.
        $other = array_map(fn (QueryBuilder $debts) => $debts->selectRaw('- coalesce(sum(d.net), 0)'), $this->debts->ofOuterCustomer());
        $sold = $completed()->selectRaw('coalesce(sum(sales.total), 0)')->toBase();
        $returned = $returns()->selectRaw('coalesce(sum(sale_returns.total), 0)')->toBase();

        ['overdue' => $overdue, 'pay_by' => $payBy] = $this->overdue->columns();

        return [
            'sales_overdue' => $overdue,
            'sales_pay_by' => $payBy,
            'sales_due' => self::difference($due, $credited, $paid, ...$other),
            'shop_spent' => self::difference($sold, $returned),
            'shop_count' => $completed()->selectRaw('count(*)')->toBase(),
            'shop_last_at' => $completed()->selectRaw('max(sales.sold_at)')->toBase(),
        ];
    }

    public function filter(Builder $customers, array $filters): void {}

    /** `(first) − (second) − …` as one scalar query, bindings in order. */
    private static function difference(QueryBuilder ...$parts): QueryBuilder
    {
        $sql = implode(' - ', array_map(fn ($q) => '('.$q->toSql().')', $parts));
        $bindings = array_merge(...array_map(fn ($q) => $q->getBindings(), $parts));

        return DB::query()->selectRaw($sql, $bindings);
    }
}
