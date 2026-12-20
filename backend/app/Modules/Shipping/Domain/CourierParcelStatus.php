<?php

namespace App\Modules\Shipping\Domain;

/**
 * SHIP1: a parcel status as the courier's API reports it (`raw`), with what it means for the
 * store's shipment (`outcome`):
 *
 * - `in_transit`: the courier has the parcel and it is on its way (or on hold);
 * - `delivered`: delivered and settled by the courier;
 * - `returned`: cancelled by the courier (refused / undeliverable): the parcel comes back;
 * - null: nothing to record yet — just booked, waiting for the courier's own approval,
 *   partially delivered (staff check the cash and the returned items by hand) or a status
 *   this code does not know.
 */
final readonly class CourierParcelStatus
{
    public const IN_TRANSIT = 'in_transit';

    public const DELIVERED = 'delivered';

    public const RETURNED = 'returned';

    private const STEADFAST = [
        'in_review' => ['Booked, under review', null],
        'pending' => ['On the way', self::IN_TRANSIT],
        'hold' => ['On hold', self::IN_TRANSIT],
        'delivered_approval_pending' => ['Delivered, awaiting courier approval', null],
        'partial_delivered_approval_pending' => ['Partly delivered, awaiting courier approval', null],
        'cancelled_approval_pending' => ['Cancelled, awaiting courier approval', null],
        'unknown_approval_pending' => ['Unknown, awaiting courier approval', null],
        'delivered' => ['Delivered', self::DELIVERED],
        'partial_delivered' => ['Partly delivered', null],
        'cancelled' => ['Cancelled by the courier', self::RETURNED],
        'unknown' => ['Unknown — contact the courier', null],
    ];

    /**
     * SHIP2: Pathao reports the same step two ways: as a webhook event (`order.in-transit`)
     * and as an `order_status` value (`In_Transit`, `Pickup_Requested`). Both are normalized
     * (lower case, no `order.` prefix, `-` and spaces as `_`) before this lookup.
     */
    private const PATHAO = [
        'created' => ['Booked', null],
        'order_created' => ['Booked', null],
        'updated' => ['Booking updated', null],
        'pickup_requested' => ['Pickup requested', null],
        'assigned_for_pickup' => ['Rider assigned for pickup', null],
        'pickup_failed' => ['Pickup failed', null],
        'pickup_cancelled' => ['Pickup cancelled', null],
        'picked' => ['Picked up', self::IN_TRANSIT],
        'at_the_sorting_hub' => ['At the sorting hub', self::IN_TRANSIT],
        'in_transit' => ['On the way', self::IN_TRANSIT],
        'received_at_last_mile_hub' => ['At the delivery hub', self::IN_TRANSIT],
        'assigned_for_delivery' => ['Out for delivery', self::IN_TRANSIT],
        'on_hold' => ['On hold', self::IN_TRANSIT],
        'delivery_failed' => ['Delivery failed', null],
        'delivered' => ['Delivered', self::DELIVERED],
        'partial_delivery' => ['Partly delivered', null],
        'returned' => ['Returned', self::RETURNED],
        'return' => ['Returned', self::RETURNED],
        'paid_return' => ['Returned (paid return)', self::RETURNED],
        'exchanged' => ['Exchanged', null],
        'exchange' => ['Exchanged', null],
        'paid' => ['Paid out by the courier', null],
        'payment_invoice' => ['Paid out by the courier', null],
    ];

    private function __construct(
        public string $raw,
        public string $label,
        public ?string $outcome,
    ) {}

    public static function steadfast(string $raw): self
    {
        $raw = mb_substr(strtolower(trim($raw)), 0, 40);
        [$label, $outcome] = self::STEADFAST[$raw] ?? [ucfirst(str_replace('_', ' ', $raw)), null];

        return new self($raw, $label, $outcome);
    }

    public static function pathao(string $raw): self
    {
        $raw = strtolower(trim($raw));
        $raw = str_starts_with($raw, 'order.') ? substr($raw, 6) : $raw;
        $raw = mb_substr((string) preg_replace('/[\s-]+/', '_', $raw), 0, 40);
        [$label, $outcome] = self::PATHAO[$raw] ?? [ucfirst(str_replace('_', ' ', $raw)), null];

        return new self($raw, $label, $outcome);
    }

    public static function of(CourierProvider $provider, string $raw): self
    {
        return match ($provider) {
            CourierProvider::Steadfast => self::steadfast($raw),
            CourierProvider::Pathao => self::pathao($raw),
        };
    }

    /**
     * The label of a stored status. Without the provider, both maps are tried: Steadfast first, then
     * Pathao (they share only `delivered`, which means the same in both).
     */
    public static function labelOf(?CourierProvider $provider, ?string $raw): ?string
    {
        if ($raw === null || $raw === '') {
            return null;
        }
        if ($provider !== null) {
            return self::of($provider, $raw)->label;
        }
        $key = strtolower($raw);

        return isset(self::STEADFAST[$key]) ? self::steadfast($raw)->label : self::pathao($raw)->label;
    }
}
