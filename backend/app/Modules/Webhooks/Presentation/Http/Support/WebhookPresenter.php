<?php

namespace App\Modules\Webhooks\Presentation\Http\Support;

use App\Modules\Webhooks\Infrastructure\Models\WebhookDelivery;
use App\Modules\Webhooks\Infrastructure\Models\WebhookEndpoint;

/**
 * WH1: endpoints (never their secret — only create / rotate return it) and deliveries (the list
 * leaves out payload and response; the detail carries both).
 */
final class WebhookPresenter
{
    /** @return array<string, mixed> */
    public function endpoint(WebhookEndpoint $e): array
    {
        $last = $e->relationLoaded('lastDelivery') ? $e->getRelation('lastDelivery') : null;

        return [
            'id' => $e->id,
            'url' => $e->url,
            'description' => $e->description,
            'events' => $e->events,
            'is_active' => $e->is_active,
            'secret_hint' => 'whsec_…'.substr($e->secret, -4),
            'last_delivery' => $last instanceof WebhookDelivery ? ['status' => $last->status, 'event' => $last->event, 'at' => $last->created_at->toIso8601String()] : null,
            'created_at' => $e->created_at?->toIso8601String(),
            'updated_at' => $e->updated_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    public function delivery(WebhookDelivery $d, bool $detail = false): array
    {
        return [
            'id' => $d->id,
            'webhook_endpoint_id' => $d->webhook_endpoint_id,
            'event' => $d->event,
            'event_id' => $d->event_id,
            'status' => $d->status,
            'attempts' => $d->attempts,
            'response_status' => $d->response_status,
            'error' => $d->error,
            'duration_ms' => $d->duration_ms,
            'next_attempt_at' => $d->next_attempt_at?->toIso8601String(),
            'delivered_at' => $d->delivered_at?->toIso8601String(),
            'created_at' => $d->created_at->toIso8601String(),
        ] + ($detail ? ['payload' => $d->payload, 'response_body' => $d->response_body] : []);
    }
}
