<?php

namespace App\Modules\Webhooks\Application\Listeners;

use App\Modules\Inventory\Application\Events\StockFellBelowReorderLevel;
use App\Modules\Orders\Application\Events\OrderPlaced;
use App\Modules\Orders\Application\Events\OrderStatusChanged;
use App\Modules\Sales\Application\Events\SaleCompleted;
use App\Modules\Webhooks\Application\Services\WebhookDispatcher;
use App\Modules\Webhooks\Infrastructure\EventPayloads;
use Throwable;

/**
 * WH1: turns the modules' events (all dispatched after their transaction commits) into
 * webhook deliveries. A failure here is reported, never thrown: the sale, order or stock
 * movement stands whatever happens to its webhook.
 */
class QueueWebhookEvents
{
    public function __construct(private readonly WebhookDispatcher $dispatcher, private readonly EventPayloads $payloads) {}

    public function saleCompleted(SaleCompleted $event): void
    {
        $this->send($event->organizationId, 'sale.completed', fn () => $this->payloads->sale($event->organizationId, $event->saleId));
    }

    public function orderPlaced(OrderPlaced $event): void
    {
        $this->send($event->organizationId, 'order.placed', fn () => $this->payloads->order($event->organizationId, $event->orderId));
    }

    public function orderStatusChanged(OrderStatusChanged $event): void
    {
        $this->send($event->organizationId, 'order.status_changed', function () use ($event) {
            $order = $this->payloads->order($event->organizationId, $event->orderId);

            return $order === null ? null : $order + ['from' => $event->from, 'to' => $event->to, 'changed_by' => $event->actorType];
        });
    }

    public function stockLow(StockFellBelowReorderLevel $event): void
    {
        $this->send($event->organizationId, 'stock.low', function () use ($event) {
            $variant = $this->payloads->variant($event->organizationId, $event->variantId);

            return $variant === null ? null : $variant + [
                'branch_id' => $event->branchId,
                'store_id' => $event->storeId,
                'quantity' => $event->quantity,
                'reorder_level' => $event->reorderLevel,
            ];
        });
    }

    /**
     * @param  callable(): ?array<string, mixed>  $data  read only when an endpoint listens
     */
    private function send(string $organizationId, string $event, callable $data): void
    {
        try {
            if (! $this->dispatcher->listened($organizationId, $event)) {
                return;
            }
            $payload = $data();
            if ($payload !== null) {
                $this->dispatcher->dispatch($organizationId, $event, $payload);
            }
        } catch (Throwable $e) {
            report($e);
        }
    }
}
