<?php

namespace App\Modules\Purchasing\Application\Queries;

use App\Modules\Purchasing\Application\Services\SupplierAllocator;
use App\Modules\Suppliers\Application\Contracts\OpeningBalanceUsage;
use Illuminate\Support\Facades\DB;

/**
 * SU-01: an opening balance with allocations on either side (a bill paid, or an opening advance
 * spent) must not change, or the allocations would point at an amount that no longer exists.
 * Takes the supplier's allocation lock (held to the end of the caller's transaction), so no
 * allocation can be added between this check and the supplier save.
 */
class AppliedOpeningBalances implements OpeningBalanceUsage
{
    public function isApplied(string $organizationId, string $supplierId): bool
    {
        SupplierAllocator::lock($supplierId);

        return DB::table('supplier_allocations')
            ->where('organization_id', $organizationId)
            ->where('supplier_id', $supplierId)
            ->where(fn ($q) => $q->where('debit_type', 'opening_balance')->orWhere('credit_type', 'opening_balance'))
            ->exists();
    }
}
