<?php

namespace App\Modules\Orders\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerTimelineSource;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use Carbon\CarbonImmutable;

/**
 * CU1b: web orders (not failed payment attempts) and web returns on a customer's timeline,
 * at the time they were placed / requested, with their current status.
 */
class OrderCustomerTimeline implements CustomerTimelineSource
{
    public function permissions(): array
    {
        return ['web_orders.view'];
    }

    public function events(Customer $customer, ?CarbonImmutable $before, int $limit, ?array $branchIds): array
    {
        $orders = Order::query()->where('customer_id', $customer->id)->where('status', '!=', OrderStatus::Failed->value)
            ->when($before, fn ($q) => $q->where('placed_at', '<=', $before))
            ->orderByDesc('placed_at')->limit($limit)->get()
            ->map(fn (Order $o) => [
                'type' => 'web_order', 'at' => $o->placed_at, 'id' => $o->id, 'number' => $o->number,
                'amount' => (string) $o->total, 'currency' => $o->currency,
                'status' => $o->status->value, 'status_label' => $o->status->label(), 'actor_id' => $o->created_by,
            ]);

        $returns = OrderReturn::query()->select('order_returns.*')
            ->join('orders', 'orders.id', '=', 'order_returns.order_id')
            ->where('orders.customer_id', $customer->id)
            ->when($before, fn ($q) => $q->where('order_returns.created_at', '<=', $before))
            ->orderByDesc('order_returns.created_at')->limit($limit)->get()
            ->map(fn (OrderReturn $r) => [
                'type' => 'web_return', 'at' => $r->created_at, 'id' => $r->id, 'number' => $r->number,
                'amount' => (string) $r->refund_amount, 'currency' => $r->currency,
                'status' => $r->status->value, 'status_label' => $r->status->label(), 'actor_id' => $r->requested_by_user_id,
            ]);

        return [...$orders->all(), ...$returns->all()];
    }
}
