<?php

namespace App\Modules\Suppliers\Application\Contracts;

/**
 * SU-01: whether money is applied to a supplier's opening balance. The allocations belong to
 * Purchasing, which binds the implementation. Called inside the supplier save transaction; an
 * implementation may take locks so that no allocation is added while the supplier is saved.
 */
interface OpeningBalanceUsage
{
    public function isApplied(string $organizationId, string $supplierId): bool;
}
