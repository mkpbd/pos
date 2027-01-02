<?php

namespace App\Modules\Orders\Application\Contracts;

use DateTimeInterface;

/**
 * SGP1: how many units of each product were ordered online, for the popularity figures of the
 * online catalog. Counts the orders that stand as sales (the same ones as OrderBaskets:
 * confirmed, processing, shipped or delivered, not refunded in full), except those whose parcel
 * the courier brought back, minus the units that came back in a received return; a return counts
 * against the period of its order.
 */
interface OrderedUnits
{
    /**
     * @return array<string, array{recent: string, total: string}> product id => net units ordered since `$since` and in total
     */
    public function byProduct(string $organizationId, DateTimeInterface $since): array;
}
