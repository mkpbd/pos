<?php

namespace App\Modules\Hr\Domain;

use App\Modules\Shared\Domain\BangladeshMobile;

/**
 * How NID, bank account and phone / wallet numbers are shown in lists, audits and logs: never in
 * full (the last four digits of an NID or account, the mobile mask of BangladeshMobile).
 */
final class SensitiveNumbers
{
    public static function lastFour(?string $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        return '••••'.mb_substr($value, -min(4, max(0, mb_strlen($value) - 2)));
    }

    public static function phone(?string $value): ?string
    {
        return $value === null || $value === '' ? null : BangladeshMobile::masked($value);
    }
}
