<?php

namespace App\Modules\Webhooks\Infrastructure\Jobs;

use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Webhooks\Application\Services\WebhookDeliverer;
use App\Modules\Webhooks\Infrastructure\Models\WebhookDelivery;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Queue\Jobs\SyncJob;
use RuntimeException;

/**
 * WH1: sends a delivery, trying again after `webhooks.backoff` (1 min, 5 min, 30 min, 2 h, 6 h)
 * while the failure is retryable. A delivery that is gone (endpoint deleted), already
 * delivered, or whose endpoint was switched off is left alone. On the sync queue there is one
 * try only.
 */
class DeliverWebhookJob implements ShouldQueue
{
    use Queueable;

    public int $timeout = 30;

    public function __construct(
        public readonly string $organizationId,
        public readonly string $deliveryId,
    ) {}

    public function tries(): int
    {
        return count(self::delays()) + 1;
    }

    /** @return list<int> */
    public function backoff(): array
    {
        return self::delays();
    }

    public function handle(TenantContext $tenant, WebhookDeliverer $deliverer): void
    {
        $retry = $tenant->runAs($this->organizationId, function () use ($deliverer) {
            $delivery = WebhookDelivery::query()->with('endpoint')->find($this->deliveryId);
            if ($delivery === null || $delivery->status === WebhookDelivery::SUCCEEDED || ! $delivery->endpoint->is_active) {
                return false;
            }
            $attempt = $this->job === null || $this->job instanceof SyncJob ? 1 : $this->attempts();
            $final = $this->job === null || $this->job instanceof SyncJob || $attempt >= $this->tries();

            return $deliverer->attempt($delivery, $final, self::delays()[$attempt - 1] ?? null);
        });

        if ($retry) {
            throw new class('Webhook delivery failed; retrying.') extends RuntimeException
            {
                /** Expected and retried: not an application error worth reporting. */
                public function report(): void {}
            };
        }
    }

    /** @return list<int> */
    private static function delays(): array
    {
        return array_values(array_map('intval', (array) config('webhooks.backoff', [60, 300, 1800, 7200, 21600])));
    }
}
