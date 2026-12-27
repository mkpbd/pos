<?php

namespace App\Modules\Orders\Infrastructure;

use App\Modules\Orders\Application\Contracts\ChatOrders;
use App\Modules\Orders\Infrastructure\Models\Order;

class EloquentChatOrders implements ChatOrders
{
    private const MAX_ITEMS = 3;

    public function pick(?string $customerId, ?string $phone, ?array $branchIds, ?string $orderId = null, int $limit = 10): array
    {
        if ($customerId === null && $phone === null) {
            return [];
        }

        return Order::query()->inBranches($branchIds)
            ->when($customerId !== null, fn ($q) => $q->where('customer_id', $customerId), fn ($q) => $q->where('contact_phone', $phone))
            ->when($orderId !== null, fn ($q) => $q->whereKey($orderId))
            ->with('lines')->orderByDesc('placed_at')->orderByDesc('id')->limit($limit)->get()
            ->map(fn (Order $order) => [
                'id' => $order->id,
                'number' => $order->number,
                'status' => $order->status->value,
                'status_label' => $order->status->label(),
                'fulfilment' => $order->fulfilment,
                'placed_at' => $order->placed_at->toIso8601String(),
                'total' => (string) $order->total,
                'currency' => $order->currency,
                'items' => $order->lines->sortBy('position')->pluck('product_name')->unique()->take(self::MAX_ITEMS)->map(fn ($n) => (string) $n)->values()->all(),
            ])->values()->all();
    }

    public function cards(array $ids): array
    {
        return Order::query()->whereKey($ids)->get(['id', 'number', 'status', 'fulfilment', 'placed_at', 'customer_id'])
            ->mapWithKeys(fn (Order $order) => [$order->id => [
                'number' => $order->number,
                'status' => $order->status->value,
                'status_label' => $order->status->label(),
                'fulfilment' => $order->fulfilment,
                'placed_at' => $order->placed_at->toIso8601String(),
                'customer_id' => $order->customer_id,
            ]])->all();
    }
}
