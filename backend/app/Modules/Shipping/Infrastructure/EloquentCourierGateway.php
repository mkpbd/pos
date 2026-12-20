<?php

namespace App\Modules\Shipping\Infrastructure;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shipping\Application\Contracts\CourierGateway;
use App\Modules\Shipping\Domain\CourierParcelStatus;
use App\Modules\Shipping\Domain\CourierProvider;
use App\Modules\Shipping\Infrastructure\Couriers\SteadfastClient;
use App\Modules\Shipping\Infrastructure\Models\Courier;

class EloquentCourierGateway implements CourierGateway
{
    public function canBook(string $courierId): bool
    {
        $courier = $this->courier($courierId);

        return $courier !== null && $courier->is_active && $courier->hasApi();
    }

    public function book(string $courierId, array $parcel): array
    {
        $courier = $this->connected($courierId);
        $booked = self::client($courier)->createOrder($parcel);

        return [
            'consignment_id' => $booked['consignment_id'],
            'tracking_code' => $booked['tracking_code'],
            'status' => CourierParcelStatus::steadfast($booked['status']),
        ];
    }

    public function status(string $courierId, string $consignmentId): CourierParcelStatus
    {
        $courier = $this->connected($courierId, activeOnly: false);

        return CourierParcelStatus::steadfast(self::client($courier)->statusByConsignment($consignmentId));
    }

    public function webhookOrganization(string $courierId, ?string $authorization): ?string
    {
        if (preg_match('/^[0-9a-f-]{36}$/i', $courierId) !== 1 || ! is_string($authorization)) {
            return null;
        }
        /** @var Courier|null $courier */
        $courier = Courier::query()->withoutGlobalScope('organization')->find($courierId);
        $token = $courier?->webhook_token;
        // Never compare against an unset token: "Bearer " alone would match.
        if ($courier === null || $courier->provider === null || ! is_string($token) || $token === '') {
            return null;
        }

        return hash_equals('Bearer '.$token, $authorization) ? $courier->organization_id : null;
    }

    public function webhookUpdate(string $courierId, array $payload): ?array
    {
        $consignment = $payload['consignment_id'] ?? null;
        $status = $payload['status'] ?? null;
        // Steadfast also sends `notification_type: tracking_update` messages without a delivery status.
        if ((! is_string($consignment) && ! is_int($consignment)) || ! is_string($status) || trim($status) === '') {
            return null;
        }
        $consignment = trim((string) $consignment);
        if ($consignment === '' || mb_strlen($consignment) > 40) {
            return null;
        }

        return ['consignment_id' => $consignment, 'status' => CourierParcelStatus::steadfast($status)];
    }

    public static function client(Courier $courier): SteadfastClient
    {
        return match ($courier->provider) {
            CourierProvider::Steadfast => new SteadfastClient((string) $courier->api_key, (string) $courier->secret_key),
            null => throw self::notConnected($courier->name),
        };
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
