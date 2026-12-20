<?php

namespace App\Modules\Shipping\Application\Contracts;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shipping\Domain\CourierParcelStatus;

/**
 * SHIP1: booking parcels with, and reading statuses from, a courier's merchant API — for
 * the Orders module (pickup requests, status sync, the courier's status webhook). The
 * courier must belong to the current organization, except for webhookOrganization(), which
 * runs before any organization is known.
 */
interface CourierGateway
{
    /**
     * Whether the courier is active and linked to a merchant API with its keys set.
     */
    public function canBook(string $courierId): bool;

    /**
     * Books one parcel (a pickup request): the courier will collect it from the store.
     *
     * @param  array{invoice: string, recipient_name: string, recipient_phone: string, recipient_address: string, cod_amount: string, note?: ?string, item_description?: ?string, item_quantity?: ?int}  $parcel
     * @return array{consignment_id: string, tracking_code: ?string, status: CourierParcelStatus}
     *
     * @throws BusinessRuleViolation COURIER_NOT_CONNECTED, COURIER_API_ERROR
     */
    public function book(string $courierId, array $parcel): array;

    /**
     * @throws BusinessRuleViolation COURIER_NOT_CONNECTED, COURIER_API_ERROR
     */
    public function status(string $courierId, string $consignmentId): CourierParcelStatus;

    /**
     * The organization of an API-linked courier when the request carries its webhook token,
     * compared in constant time; null otherwise. Steadfast sends `Authorization: Bearer
     * <token>`, Pathao (SHIP2) `X-Pathao-Signature: <secret>`.
     *
     * @param  array<string, ?string>  $headers  lower-case header name => value
     */
    public function webhookOrganization(string $courierId, array $headers): ?string;

    /**
     * The parcel update in a webhook payload; null when the payload is not a delivery-status
     * update (a tracking message, Pathao's `webhook_integration` handshake).
     *
     * @param  array<string, mixed>  $payload
     * @return array{consignment_id: string, status: CourierParcelStatus}|null
     */
    public function webhookUpdate(string $courierId, array $payload): ?array;

    /**
     * How to answer an accepted webhook: Pathao (SHIP2) wants HTTP 202 with its integration
     * header; Steadfast a plain 200.
     *
     * @return array{status: int, headers: array<string, string>}
     */
    public function webhookReply(string $courierId): array;
}
