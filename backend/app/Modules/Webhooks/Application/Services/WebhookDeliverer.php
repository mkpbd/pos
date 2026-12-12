<?php

namespace App\Modules\Webhooks\Application\Services;

use App\Modules\Webhooks\Domain\WebhookSignature;
use App\Modules\Webhooks\Infrastructure\Http\WebhookClient;
use App\Modules\Webhooks\Infrastructure\Models\WebhookDelivery;

/**
 * WH1: one try of a delivery — the stored envelope as JSON, signed with the endpoint's secret,
 * POSTed by the WebhookClient; the outcome is written on the delivery. Returns true when the
 * caller should try again later (a retryable failure and not the last try): the delivery then
 * stays `pending` with `next_attempt_at`. The last try's failure marks it `failed`.
 */
final class WebhookDeliverer
{
    public function __construct(private readonly WebhookClient $client) {}

    public function attempt(WebhookDelivery $delivery, bool $final, ?int $retryInSeconds = null): bool
    {
        $endpoint = $delivery->endpoint;
        $body = (string) json_encode($delivery->payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $now = now()->toImmutable();

        $result = $this->client->post($endpoint->url, $body, [
            'X-Webhook-Event' => $delivery->event,
            'X-Webhook-Id' => $delivery->event_id,
            'X-Webhook-Delivery' => $delivery->id,
            'X-Webhook-Signature' => WebhookSignature::header($endpoint->secret, $now->getTimestamp(), $body),
        ]);

        $retry = ! $result['ok'] && $result['retryable'] && ! $final;
        $delivery->fill([
            'attempts' => $delivery->attempts + 1,
            'response_status' => $result['response_status'],
            'response_body' => $result['response_body'],
            'error' => $result['error'],
            'duration_ms' => $result['duration_ms'],
            'status' => $result['ok'] ? WebhookDelivery::SUCCEEDED : ($retry ? WebhookDelivery::PENDING : WebhookDelivery::FAILED),
            'delivered_at' => $result['ok'] ? $now : null,
            'next_attempt_at' => $retry && $retryInSeconds !== null ? $now->addSeconds($retryInSeconds) : null,
        ])->save();

        return $retry;
    }
}
