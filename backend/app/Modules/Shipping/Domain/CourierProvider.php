<?php

namespace App\Modules\Shipping\Domain;

/**
 * SHIP1: courier companies whose merchant API the store can book parcels with.
 */
enum CourierProvider: string
{
    case Steadfast = 'steadfast';

    public function label(): string
    {
        return match ($this) {
            self::Steadfast => 'Steadfast',
        };
    }
}
