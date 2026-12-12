<?php

namespace App\Modules\Webhooks\Application\Services;

use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Webhooks\Infrastructure\Jobs\DeliverWebhookJob;
use App\Modules\Webhooks\Infrastructure\Models\WebhookDelivery;
use App\Modules\Webhooks\Infrastructure\Models\WebhookEndpoint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * WH1: an event of the organization becomes one delivery per active endpoint that subscribes
 * to it — all with the same envelope and `event_id` — and each is queued once the current
 * transaction (if any) commits. No endpoint, no rows.
 *
 * Envelope: `{id, event, created_at (UTC), organization_id, data}`.
 */
final class WebhookDispatcher
{
    public function __construct(private readonly TenantContext $tenant) {}

    /** Whether an active endpoint of the organization subscribes to $event (checked before building the data). */
    public function listened(string $organizationId, string $event): bool
    {
        return $this->tenant->runAs($organizationId, fn () => WebhookEndpoint::query()
            ->where('is_active', true)->whereJsonContains('events', $event)->exists());
    }

    /**
     * @param  array<string, mixed>  $data
     * @return list<WebhookDelivery>
     */
    public function dispatch(string $organizationId, string $event, array $data, ?WebhookEndpoint $only = null): array
    {
        return $this->tenant->runAs($organizationId, function () use ($organizationId, $event, $data, $only) {
            $endpoints = $only !== null ? collect([$only]) : WebhookEndpoint::query()
                ->where('is_active', true)
                ->whereJsonContains('events', $event)
                ->get();
            if ($endpoints->isEmpty()) {
                return [];
            }

            $payload = [
                'id' => (string) Str::uuid(),
                'event' => $event,
                'created_at' => now()->utc()->format('Y-m-d\TH:i:s\Z'),
                'organization_id' => $organizationId,
                'data' => $data,
            ];
            $deliveries = $endpoints->map(fn (WebhookEndpoint $endpoint) => WebhookDelivery::query()->create([
                'webhook_endpoint_id' => $endpoint->id,
                'event' => $event,
                'event_id' => $payload['id'],
                'payload' => $payload,
            ]))->all();

            if ($only === null) {
                DB::afterCommit(function () use ($organizationId, $deliveries) {
                    foreach ($deliveries as $delivery) {
                        DeliverWebhookJob::dispatch($organizationId, $delivery->id);
                    }
                });
            }

            return array_values($deliveries);
        });
    }
}
