<?php

namespace App\Modules\Suppliers\Application\Services;

use App\Modules\Suppliers\Application\Contracts\OpeningBalanceUsage;

/**
 * Used when no purchasing module is installed: nothing can be applied to an opening balance.
 */
class NoOpeningBalanceUsage implements OpeningBalanceUsage
{
    public function isApplied(string $organizationId, string $supplierId): bool
    {
        return false;
    }
}
