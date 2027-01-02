<?php

namespace App\Modules\Orders\Infrastructure;

use App\Modules\Orders\Domain\OrderPaymentMethod;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Domain\ReturnStatus;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use App\Modules\Sales\Application\Contracts\CustomerDebtSource;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Eloquent\Builder as EloquentBuilder;
use Illuminate\Database\Query\Builder;

/**
 * CT3: online orders bought on credit. Owed from delivery — the total less what returns took
 * off it (`credited_total`) — like the books, where a delivered order debits receivables;
 * before delivery the total only holds its room in the credit limit. A cancelled order is
 * neither. CustomerDuesReport reads the same rows.
 */
class OnAccountOrders implements CustomerDebtSource
{
    public function debts(): Builder
    {
        return self::delivered()->select(['orders.customer_id', 'orders.id', 'orders.due_date'])
            ->selectRaw('orders.delivered_at as at, orders.total - orders.credited_total as net')->toBase();
    }

    public function held(): Builder
    {
        return self::onAccount()->whereIn('orders.status', array_map(fn (OrderStatus $s) => $s->value, [
            OrderStatus::PendingPayment, OrderStatus::PendingConfirmation, OrderStatus::Confirmed, OrderStatus::Processing, OrderStatus::Shipped,
        ]))->select('orders.customer_id')->selectRaw('orders.total as amount')->toBase();
    }

    public function entries(string $customerId, ?array $branchIds): array
    {
        $orders = self::delivered()->where('orders.customer_id', $customerId)
            ->when($branchIds !== null, fn (EloquentBuilder $q) => $q->whereIn('orders.branch_id', $branchIds))->get()->keyBy('id');
        $entries = $orders->map(fn (Order $o) => [
            'at' => $o->delivered_at, 'type' => 'web_order', 'id' => $o->id, 'number' => $o->number, 'description' => 'Online order', 'amount' => (string) $o->total,
        ])->values()->all();
        foreach (OrderReturn::query()->whereIn('order_id', $orders->keys())->where('status', ReturnStatus::Refunded)->get() as $return) {
            $row = ['at' => $return->refunded_at, 'id' => $return->id, 'number' => $return->number];
            $entries[] = $row + ['type' => 'web_order_return', 'description' => 'Goods returned', 'amount' => Decimal::negate((string) $return->refund_amount, 2)];
            $paidOut = Decimal::sub((string) $return->refund_amount, (string) $return->credited_total, 2);
            if (! Decimal::isZero($paidOut)) {
                $entries[] = $row + ['type' => 'web_order_refund', 'description' => 'Refunded', 'amount' => $paidOut];
            }
        }

        return $entries;
    }

    /** @return EloquentBuilder<Order> */
    private static function delivered(): EloquentBuilder
    {
        return self::onAccount()->where('orders.status', OrderStatus::Delivered->value);
    }

    /** @return EloquentBuilder<Order> */
    private static function onAccount(): EloquentBuilder
    {
        return Order::query()->where('orders.payment_method', OrderPaymentMethod::OnAccount->value);
    }
}
