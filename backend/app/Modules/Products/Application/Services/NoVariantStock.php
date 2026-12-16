<?php

namespace App\Modules\Products\Application\Services;

use App\Modules\Products\Application\Contracts\VariantStock;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Database\Query\Builder;

/**
 * Used when no inventory module is installed: no stock, no history, no stock postings.
 */
class NoVariantStock implements VariantStock
{
    public function levels(TenantUser $user, array $variantIds): ?array
    {
        return null;
    }

    public function totals(TenantUser $user): ?Builder
    {
        return null;
    }

    public function withHistory(string $organizationId, array $variantIds): array
    {
        return [];
    }

    public function postOpening(TenantUser $actor, string $storeId, array $quantities, string $note): string
    {
        throw new BusinessRuleViolation('INVENTORY_UNAVAILABLE', 'Stock cannot be recorded here.');
    }

    public function locationCodes(TenantUser $user, string $storeId, array $variantIds): array
    {
        return [];
    }

    public function averageCosts(TenantUser $user, array $variantIds, ?string $storeId = null): array
    {
        return array_fill_keys($variantIds, '0.0000');
    }
}
