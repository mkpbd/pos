<?php

namespace App\Modules\Webhooks\Application\Actions;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Webhooks\Application\Services\WebhookDeliverer;
use App\Modules\Webhooks\Application\Services\WebhookDispatcher;
use App\Modules\Webhooks\Domain\WebhookEvents;
use App\Modules\Webhooks\Infrastructure\Jobs\DeliverWebhookJob;
use App\Modules\Webhooks\Infrastructure\Models\WebhookDelivery;
use App\Modules\Webhooks\Infrastructure\Models\WebhookEndpoint;

/**
 * WH1: the staff-triggered sends. `test` sends a `ping` to one endpoint right away (one try, even
 * when the endpoint is switched off) and returns the delivery with the receiver's answer.
 * `retry` queues a failed delivery again (same envelope and event id) — not while the endpoint
 * is off, and never a delivered or still pending one.
 */
final class SendWebhookDeliveries
{
    public function __construct(private readonly WebhookDispatcher $dispatcher, private readonly WebhookDeliverer $deliverer) {}

    public function test(WebhookEndpoint $endpoint, string $userName): WebhookDelivery
    {
        [$delivery] = $this->dispatcher->dispatch($endpoint->organization_id, WebhookEvents::PING, [
            'message' => 'Test event from your POS.',
            'sent_by' => $userName,
        ], $endpoint);
        $delivery->setRelation('endpoint', $endpoint);
        $this->deliverer->attempt($delivery, true);

        return $delivery->refresh();
    }

    public function retry(WebhookDelivery $delivery): WebhookDelivery
    {
        if ($delivery->status !== WebhookDelivery::FAILED) {
            throw new BusinessRuleViolation('WEBHOOK_NOT_FAILED', 'Only a failed delivery can be sent again.', ['status' => $delivery->status]);
        }
        if (! $delivery->endpoint->is_active) {
            throw new BusinessRuleViolation('WEBHOOK_ENDPOINT_OFF', 'Switch the endpoint on before sending again.');
        }
        $delivery->fill(['status' => WebhookDelivery::PENDING, 'next_attempt_at' => null])->save();
        DeliverWebhookJob::dispatch($delivery->organization_id, $delivery->id);

        return $delivery->refresh();
    }
}
