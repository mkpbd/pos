<?php

namespace App\Modules\Orders\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerListFigures;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Infrastructure\Models\Order;
use Illuminate\Database\Eloquent\Builder;

/**
 * CU1: online figures of the customer list, as on the customer's web activity card:
 * `online_spent` = paid − refunded (CT3: an order on account counts from delivery, less what was
 * returned); `online_count` and `online_last_at` leave out cancelled
 * and failed orders.
 */
class OrderCustomerListFigures implements CustomerListFigures
{
    /** What one order adds to the customer's spending. */
    public const SPENT = "CASE WHEN orders.payment_method <> 'on_account' THEN orders.paid_total - orders.refunded_total"
        ." WHEN orders.status = 'delivered' THEN orders.total - orders.credited_total - orders.refunded_total ELSE 0 END";

    public function columns(): array
    {
        $orders = fn () => Order::query()->whereColumn('orders.customer_id', 'customers.id');
        $placed = fn () => $orders()->whereNotIn('orders.status', [OrderStatus::Cancelled->value, OrderStatus::Failed->value]);

        return [
            'online_spent' => $orders()->selectRaw('coalesce(sum('.self::SPENT.'), 0)')->toBase(),
            'online_count' => $placed()->selectRaw('count(*)')->toBase(),
            'online_last_at' => $placed()->selectRaw('max(orders.placed_at)')->toBase(),
        ];
    }

    public function filter(Builder $customers, array $filters): void {}
}
