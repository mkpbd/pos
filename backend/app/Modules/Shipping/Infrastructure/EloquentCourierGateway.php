<?php

namespace App\Modules\Shipping\Infrastructure;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shipping\Application\Contracts\CourierGateway;
use App\Modules\Shipping\Domain\CourierParcelStatus;
use App\Modules\Shipping\Domain\CourierProvider;
use App\Modules\Shipping\Infrastructure\Couriers\PathaoClient;
use App\Modules\Shipping\Infrastructure\Couriers\SteadfastClient;
use App\Modules\Shipping\Infrastructure\Models\Courier;

class EloquentCourierGateway implements CourierGateway
{
    /**
     * SHIP2: the value Pathao's webhook setup expects back in
     * `X-Pathao-Merchant-Webhook-Integration-Secret` (a fixed value from Pathao's own plugin).
     */
    public const PATHAO_INTEGRATION_SECRET = 'f3992ecc-59da-4cbe-a049-a13da2018d51';

    public function canBook(string $courierId): bool
    {
        $courier = $this->courier($courierId);

        return $courier !== null && $courier->is_active && $courier->hasApi();
    }

    public function book(string $courierId, array $parcel): array
    {
        $courier = $this->connected($courierId);
        /** @var CourierProvider $provider */
        $provider = $courier->provider;
        $booked = match ($provider) {
            CourierProvider::Steadfast => self::steadfast($courier)->createOrder($parcel),
            CourierProvider::Pathao => self::pathao($courier)->createOrder((int) $courier->storeId(), $parcel),
        };

        return [
            'consignment_id' => $booked['consignment_id'],
            'tracking_code' => $booked['tracking_code'],
            'status' => CourierParcelStatus::of($provider, $booked['status']),
        ];
    }

    public function status(string $courierId, string $consignmentId): CourierParcelStatus
    {
        $courier = $this->connected($courierId, activeOnly: false);
        /** @var CourierProvider $provider */
        $provider = $courier->provider;
        $raw = match ($provider) {
            CourierProvider::Steadfast => self::steadfast($courier)->statusByConsignment($consignmentId),
            CourierProvider::Pathao => self::pathao($courier)->orderStatus($consignmentId),
        };

        return CourierParcelStatus::of($provider, $raw);
    }

    public function webhookOrganization(string $courierId, array $headers): ?string
    {
        if (preg_match('/^[0-9a-f-]{36}$/i', $courierId) !== 1) {
            return null;
        }
        /** @var Courier|null $courier */
        $courier = Courier::query()->withoutGlobalScope('organization')->find($courierId);
        $token = $courier?->webhook_token;
        // Never compare against an unset token: "Bearer " alone would match.
        if ($courier === null || $courier->provider === null || ! is_string($token) || $token === '') {
            return null;
        }
        [$sent, $expected] = match ($courier->provider) {
            CourierProvider::Steadfast => [$headers['authorization'] ?? null, 'Bearer '.$token],
            CourierProvider::Pathao => [$headers['x-pathao-signature'] ?? null, $token],
        };

        return is_string($sent) && hash_equals($expected, $sent) ? $courier->organization_id : null;
    }

    public function webhookUpdate(string $courierId, array $payload): ?array
    {
        $provider = $this->courierAnyOrg($courierId)?->provider;
        $consignment = $payload['consignment_id'] ?? null;
        $status = match ($provider) {
            CourierProvider::Pathao => self::pathaoWebhookStatus($payload),
            // Steadfast also sends `notification_type: tracking_update` messages without a delivery status.
            CourierProvider::Steadfast => $payload['status'] ?? null,
            null => null,
        };
        if ($provider === null || (! is_string($consignment) && ! is_int($consignment)) || ! is_string($status) || trim($status) === '') {
            return null;
        }
        $consignment = trim((string) $consignment);
        if ($consignment === '' || mb_strlen($consignment) > 40) {
            return null;
        }

        return ['consignment_id' => $consignment, 'status' => CourierParcelStatus::of($provider, $status)];
    }

    public function webhookReply(string $courierId): array
    {
        return $this->courierAnyOrg($courierId)?->provider === CourierProvider::Pathao
            ? ['status' => 202, 'headers' => ['X-Pathao-Merchant-Webhook-Integration-Secret' => self::PATHAO_INTEGRATION_SECRET]]
            : ['status' => 200, 'headers' => []];
    }

    /**
     * Pathao names the step in `event` (`order.in-transit`); generic events (`order.updated`)
     * carry it in `order_status`. The `webhook_integration` handshake has no parcel.
     *
     * @param  array<string, mixed>  $payload
     */
    private static function pathaoWebhookStatus(array $payload): ?string
    {
        $event = is_string($payload['event'] ?? null) ? strtolower(trim($payload['event'])) : '';
        $orderStatus = is_string($payload['order_status'] ?? null) ? trim($payload['order_status']) : '';
        if ($event === 'webhook_integration') {
            return null;
        }
        if ($event === '' || in_array($event, ['order.updated', 'order.created'], true)) {
            return $orderStatus !== '' ? $orderStatus : ($event !== '' ? $event : null);
        }

        return $event;
    }

    public static function steadfast(Courier $courier): SteadfastClient
    {
        return new SteadfastClient((string) $courier->api_key, (string) $courier->secret_key);
    }

    public static function pathao(Courier $courier): PathaoClient
    {
        return new PathaoClient((string) $courier->api_key, (string) $courier->secret_key, $courier->sandbox());
    }

    /** Webhook requests run before (and inside) the courier's organization; the id was already checked. */
    private function courierAnyOrg(string $courierId): ?Courier
    {
        if (preg_match('/^[0-9a-f-]{36}$/i', $courierId) !== 1) {
            return null;
        }

        return Courier::query()->withoutGlobalScope('organization')->find($courierId);
    }

    private function courier(string $courierId): ?Courier
    {
        if (preg_match('/^[0-9a-f-]{36}$/i', $courierId) !== 1) {
            return null;
        }

        return Courier::query()->find($courierId);
    }

    private function connected(string $courierId, bool $activeOnly = true): Courier
    {
        $courier = $this->courier($courierId);
        if ($courier === null || ($activeOnly && ! $courier->is_active) || ! $courier->hasApi()) {
            throw self::notConnected($courier?->name);
        }

        return $courier;
    }

    private static function notConnected(?string $name): BusinessRuleViolation
    {
        return new BusinessRuleViolation('COURIER_NOT_CONNECTED', ($name ?? 'The courier').' is not linked to a courier API. Add its API keys under Online store → Shipping → Couriers.');
    }
}
