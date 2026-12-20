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

    public static function labelOf(?CourierProvider $provider, ?string $raw): ?string
    {
        if ($raw === null || $raw === '') {
            return null;
        }

        return match ($provider) {
            CourierProvider::Steadfast, null => self::steadfast($raw)->label,
        };
    }
}
