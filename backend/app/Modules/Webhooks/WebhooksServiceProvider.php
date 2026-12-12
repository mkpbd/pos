<?php

namespace App\Modules\Webhooks;

use App\Modules\Inventory\Application\Events\StockFellBelowReorderLevel;
use App\Modules\Orders\Application\Events\OrderPlaced;
use App\Modules\Orders\Application\Events\OrderStatusChanged;
use App\Modules\Sales\Application\Events\SaleCompleted;
use App\Modules\Shared\Application\Contracts\RetentionTask;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use App\Modules\Webhooks\Application\Listeners\QueueWebhookEvents;
use App\Modules\Webhooks\Infrastructure\Retention\PruneWebhookDeliveries;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;

/**
 * WH1: outbound webhooks — the organization's endpoints, signed JSON deliveries of sale, order
 * and low-stock events (queued, retried with backoff, SSRF-guarded through the Shared outbound
 * HostGuard), the delivery log and a test ping. Listens to Sales, Orders and Inventory events;
 * reads their tables through its own EventPayloads read model.
 */
class WebhooksServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        $this->app->tag([PruneWebhookDeliveries::class], RetentionTask::TAG);
    }

    public function boot(): void
    {
        parent::boot();

        Event::listen(SaleCompleted::class, [QueueWebhookEvents::class, 'saleCompleted']);
        Event::listen(OrderPlaced::class, [QueueWebhookEvents::class, 'orderPlaced']);
        Event::listen(OrderStatusChanged::class, [QueueWebhookEvents::class, 'orderStatusChanged']);
        Event::listen(StockFellBelowReorderLevel::class, [QueueWebhookEvents::class, 'stockLow']);

        // Each test sends a real request to the shop's server: a few per staff member.
        RateLimiter::for('webhook-test', fn (Request $request) => Limit::perMinute(10)->by('webhook-test|'.($request->user()?->getAuthIdentifier() ?: $request->ip())));
    }

    protected function permissions(): array
    {
        return [
            'webhooks.manage' => 'Add, change and test outbound webhooks (they send sales, orders and stock alerts to other systems)',
        ];
    }
}
