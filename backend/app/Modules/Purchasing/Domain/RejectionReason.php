<?php

namespace App\Modules\Purchasing\Domain;

/**
 * SC5: why delivered goods were rejected at the quality check.
 */
enum RejectionReason: string
{
    case Damaged = 'damaged';
    case Expired = 'expired';
    case ShortExpiry = 'short_expiry';
    case WrongItem = 'wrong_item';
    case Quality = 'quality';
    case Other = 'other';

    public function label(): string
    {
        return match ($this) {
            self::Damaged => 'Damaged',
            self::Expired => 'Expired',
            self::ShortExpiry => 'Short expiry',
            self::WrongItem => 'Wrong item',
            self::Quality => 'Quality',
            self::Other => 'Other',
        };
    }
}
