<?php

namespace App\Modules\Shipping\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use App\Modules\Shipping\Domain\CourierProvider;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * A courier company the store hands parcels to (E10a). SHIP1: optionally linked to the
 * courier's merchant API (`provider`); the keys and the webhook token are encrypted at rest
 * and never serialized.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $name
 * @property ?string $phone
 * @property ?string $tracking_url_template contains `{tracking}`
 * @property ?CourierProvider $provider
 * @property ?string $api_key
 * @property ?string $secret_key
 * @property ?string $webhook_token
 * @property ?array{store_id?: int, sandbox?: bool} $api_options SHIP2: non-secret provider settings (Pathao)
 * @property bool $is_active
 * @property int $sort_order
 */
#[Fillable(['organization_id', 'name', 'phone', 'tracking_url_template', 'provider', 'api_key', 'secret_key', 'webhook_token', 'api_options', 'is_active', 'sort_order'])]
#[Hidden(['api_key', 'secret_key', 'webhook_token'])]
class Courier extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    protected $attributes = [
        'is_active' => true,
        'sort_order' => 0,
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'sort_order' => 'integer',
            'provider' => CourierProvider::class,
            'api_key' => 'encrypted',
            'secret_key' => 'encrypted',
            'webhook_token' => 'encrypted',
            'api_options' => 'array',
        ];
    }

    /** SHIP1: parcels can be booked through the courier's API. */
    public function hasApi(): bool
    {
        return $this->provider !== null && filled($this->api_key) && filled($this->secret_key)
            && (! $this->provider->needsStoreId() || $this->storeId() !== null);
    }

    /** SHIP2: the Pathao store parcels are picked up from. */
    public function storeId(): ?int
    {
        $id = $this->api_options['store_id'] ?? null;

        return is_int($id) && $id > 0 ? $id : null;
    }

    /** SHIP2: Pathao's sandbox instead of the live API. */
    public function sandbox(): bool
    {
        return ($this->api_options['sandbox'] ?? false) === true;
    }
}
