<?php

namespace App\Modules\Shipping\Application\Actions;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Persistence\ReferentialIntegrity;
use App\Modules\Shipping\Domain\CourierProvider;
use App\Modules\Shipping\Infrastructure\EloquentCourierGateway;
use App\Modules\Shipping\Infrastructure\Models\Courier;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Couriers (E10a). A courier that carried a shipment or sent a COD remittance cannot be
 * deleted (`IN_USE`, from the restricting foreign keys) — deactivate it instead; inactive
 * couriers cannot take new shipments.
 *
 * SHIP1: `provider` links the courier to its merchant API; `api_key` / `secret_key` are
 * write-only (left out = kept; the audit log only says that they changed). Linking makes a
 * webhook token (the courier sends it back as `Bearer <token>`); unlinking clears keys and token.
 *
 * SHIP2: Pathao also needs `store_id` (the merchant's pickup store) and may use its sandbox;
 * both live in `api_options`. Switching to another provider drops the old provider's keys.
 */
class ManageCouriers
{
    private const FIELDS = ['name', 'phone', 'tracking_url_template', 'provider', 'is_active', 'sort_order'];

    private const SECRETS = ['api_key', 'secret_key'];

    public function __construct(private readonly AuditTrail $audit) {}

    /**
     * @param  array{name: string, phone?: ?string, tracking_url_template?: ?string, is_active?: bool, sort_order?: int}  $data
     */
    public function create(array $data): Courier
    {
        return DB::transaction(function () use ($data) {
            $courier = new Courier($this->attributes($data));
            $this->applyApi($courier, $data);
            $courier->save();
            $this->audit->record('courier.created', $courier, new: $this->snapshot($courier) + ($courier->hasApi() ? ['api_keys' => 'set'] : []));

            return $courier;
        });
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function update(Courier $courier, array $data): Courier
    {
        return DB::transaction(function () use ($courier, $data) {
            $before = $this->snapshot($courier);
            $courier->fill($this->attributes($data));
            $keysChanged = $this->applyApi($courier, $data);
            $courier->save();
            [$old, $new] = Changes::between($before, $this->snapshot($courier));
            if ($keysChanged) {
                $new['api_keys'] = $courier->hasApi() ? 'changed' : 'removed';
            }
            if ($new !== []) {
                $this->audit->record('courier.updated', $courier, $old, $new);
            }

            return $courier;
        });
    }

    public function delete(Courier $courier): void
    {
        DB::transaction(function () use ($courier) {
            ReferentialIntegrity::deleteOrFail($courier, 'courier');
            $this->audit->record('courier.deleted', $courier, old: $courier->only(['name']));
        });
    }

    /**
     * SHIP1: checks the keys with the courier: Steadfast answers with the merchant balance;
     * Pathao (SHIP2) with its stores, and the saved store id must be one of them.
     *
     * @return array{ok: true, balance: ?string, store_name: ?string}
     */
    public function testConnection(Courier $courier): array
    {
        if (! $courier->hasApi()) {
            throw new BusinessRuleViolation('COURIER_NOT_CONNECTED', "{$courier->name} has no courier API keys yet.");
        }
        if ($courier->provider === CourierProvider::Steadfast) {
            return ['ok' => true, 'balance' => EloquentCourierGateway::steadfast($courier)->balance(), 'store_name' => null];
        }
        $stores = EloquentCourierGateway::pathao($courier)->stores();
        foreach ($stores as $store) {
            if ($store['store_id'] === $courier->storeId()) {
                return ['ok' => true, 'balance' => null, 'store_name' => $store['store_name']];
            }
        }
        $list = implode(', ', array_map(fn ($s) => "{$s['store_id']} ({$s['store_name']})", array_slice($stores, 0, 10)));

        throw new BusinessRuleViolation('COURIER_API_ERROR', "The keys work, but store {$courier->storeId()} is not one of your Pathao stores".($list === '' ? ' (Pathao lists none).' : ": {$list}."));
    }

    /**
     * @param  array<string, mixed>  $data
     * @return bool whether the keys changed
     */
    private function applyApi(Courier $courier, array $data): bool
    {
        $before = [$courier->api_key, $courier->secret_key, $courier->api_options];
        if ($courier->provider === null) {
            $courier->forceFill(['api_key' => null, 'secret_key' => null, 'webhook_token' => null, 'api_options' => null]);

            return array_filter($before) !== [];
        }
        // Another courier company's keys never work with this one.
        $previous = $courier->getOriginal('provider');
        if ($courier->exists && $previous !== null && $previous !== $courier->provider) {
            $courier->forceFill(['api_key' => null, 'secret_key' => null, 'api_options' => null]);
        }
        $this->applyOptions($courier, $data);
        foreach (self::SECRETS as $secret) {
            if (array_key_exists($secret, $data) && is_string($data[$secret]) && trim($data[$secret]) !== '') {
                $courier->{$secret} = trim($data[$secret]);
            }
        }
        if (blank($courier->api_key) || blank($courier->secret_key)) {
            $what = $courier->provider === CourierProvider::Pathao ? 'the client id and the client secret' : 'the API key and the secret key';

            throw ValidationException::withMessages(['api_key' => ["Enter {$what} from the {$courier->provider->label()} merchant panel."]]);
        }
        if ($courier->provider->needsStoreId() && $courier->storeId() === null) {
            throw ValidationException::withMessages(['store_id' => ['Enter the '.$courier->provider->label().' store id parcels are picked up from.']]);
        }
        if (blank($courier->webhook_token)) {
            $courier->webhook_token = Str::random(48);
        }

        return $before !== [$courier->api_key, $courier->secret_key, $courier->api_options];
    }

    /**
     * SHIP2: Pathao's store and sandbox switch (left out = kept); other providers have none.
     *
     * @param  array<string, mixed>  $data
     */
    private function applyOptions(Courier $courier, array $data): void
    {
        if (! $courier->provider?->needsStoreId()) {
            $courier->api_options = null;

            return;
        }
        $options = $courier->api_options ?? [];
        if (array_key_exists('store_id', $data)) {
            $options['store_id'] = $data['store_id'] === null ? null : (int) $data['store_id'];
        }
        if (array_key_exists('sandbox', $data)) {
            $options['sandbox'] = (bool) $data['sandbox'];
        }
        $courier->api_options = array_filter($options, fn ($v) => $v !== null) ?: null;
    }

    /**
     * @return array<string, mixed>
     */
    private function snapshot(Courier $courier): array
    {
        $values = $courier->only(self::FIELDS);
        $values['provider'] = $courier->provider?->value;
        if ($courier->provider?->needsStoreId()) {
            $values['store_id'] = $courier->storeId();
            $values['sandbox'] = $courier->sandbox();
        }

        return $values;
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function attributes(array $data): array
    {
        $attributes = array_intersect_key($data, array_flip(self::FIELDS));
        foreach (['name', 'phone', 'tracking_url_template'] as $text) {
            if (array_key_exists($text, $attributes) && is_string($attributes[$text])) {
                $attributes[$text] = trim($attributes[$text]);
                if ($text !== 'name' && $attributes[$text] === '') {
                    $attributes[$text] = null;
                }
            }
        }

        if (array_key_exists('provider', $attributes)) {
            $attributes['provider'] = is_string($attributes['provider']) && $attributes['provider'] !== '' ? CourierProvider::from($attributes['provider']) : null;
        }

        return $attributes;
    }
}
