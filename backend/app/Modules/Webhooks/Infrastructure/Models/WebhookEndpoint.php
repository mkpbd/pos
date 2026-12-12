<?php

namespace App\Modules\Webhooks\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * WH1: an address the shop's events are sent to. The signing secret is encrypted at rest and
 * shown only when it is made (create, rotate).
 *
 * @property string $id
 * @property string $organization_id
 * @property string $url
 * @property ?string $description
 * @property list<string> $events
 * @property string $secret
 * @property bool $is_active
 * @property ?string $created_by
 * @property ?string $updated_by
 */
#[Fillable(['organization_id', 'url', 'description', 'events', 'secret', 'is_active', 'created_by', 'updated_by'])]
#[Hidden(['secret'])]
class WebhookEndpoint extends Model
{
    use BelongsToOrganization, HasUuids;

    protected $attributes = ['is_active' => true];

    protected function casts(): array
    {
        return [
            'events' => 'array',
            'secret' => 'encrypted',
            'is_active' => 'boolean',
        ];
    }

    /** @return HasMany<WebhookDelivery, $this> */
    public function deliveries(): HasMany
    {
        return $this->hasMany(WebhookDelivery::class);
    }

    public function listensTo(string $event): bool
    {
        return in_array($event, $this->events, true);
    }
}
