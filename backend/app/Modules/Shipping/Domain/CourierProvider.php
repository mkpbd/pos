<?php

namespace App\Modules\Shipping\Domain;

/**
 * SHIP1: courier companies whose merchant API the store can book parcels with.
 */
enum CourierProvider: string
{
    case Steadfast = 'steadfast';
    // SHIP2.
    case Pathao = 'pathao';

    public function label(): string
    {
        return match ($this) {
            self::Steadfast => 'Steadfast',
            self::Pathao => 'Pathao',
        };
    }

    /** Pathao also needs the merchant's store id (`api_options.store_id`). */
    public function needsStoreId(): bool
    {
        return $this === self::Pathao;
    }
}
