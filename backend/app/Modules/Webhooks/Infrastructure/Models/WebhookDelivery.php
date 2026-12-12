<?php

namespace App\Modules\Webhooks\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * WH1: one event sent to one endpoint. `event_id` is the same for every endpoint the event went
 * to (receivers use it to drop repeats); `payload` is the exact envelope that is signed and sent.
 * `pending` until it succeeds (2xx) or the last try fails; `attempts` counts the tries.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $webhook_endpoint_id
 * @property string $event
 * @property string $event_id
 * @property array<string, mixed> $payload
 * @property string $status pending | succeeded | failed
 * @property int $attempts
 * @property ?int $response_status
 * @property ?string $response_body
 * @property ?string $error
 * @property ?int $duration_ms
 * @property ?CarbonImmutable $next_attempt_at
 * @property ?CarbonImmutable $delivered_at
 * @property CarbonImmutable $created_at
 */
#[Fillable(['organization_id', 'webhook_endpoint_id', 'event', 'event_id', 'payload', 'status', 'attempts', 'response_status', 'response_body', 'error', 'duration_ms', 'next_attempt_at', 'delivered_at'])]
class WebhookDelivery extends Model
{
    use BelongsToOrganization, HasUuids;

    public const PENDING = 'pending';

    public const SUCCEEDED = 'succeeded';

    public const FAILED = 'failed';

    public const STATUSES = [self::PENDING, self::SUCCEEDED, self::FAILED];

    protected $attributes = ['status' => self::PENDING, 'attempts' => 0];

    protected function casts(): array
    {
        return [
            'payload' => 'array',
            'attempts' => 'integer',
            'response_status' => 'integer',
            'duration_ms' => 'integer',
            'next_attempt_at' => 'immutable_datetime',
            'delivered_at' => 'immutable_datetime',
            'created_at' => 'immutable_datetime',
            'updated_at' => 'immutable_datetime',
        ];
    }

    /** @return BelongsTo<WebhookEndpoint, $this> */
    public function endpoint(): BelongsTo
    {
        return $this->belongsTo(WebhookEndpoint::class, 'webhook_endpoint_id');
    }
}
