<?php

namespace App\Modules\Inventory\Application\Contracts;

use App\Modules\Shared\Application\Contracts\TenantUser;
use Carbon\CarbonInterface;

/**
 * SC6: write-offs waiting for approval (stock adjustments in `pending_approval`), for the
 * approvals inbox (Purchasing) and the daily pending write-offs alert. Callers check that the
 * user holds `inventory.approve_write_off`; runs in the current tenant.
 */
interface PendingWriteOffs
{
    /**
     * The pending write-offs the user may decide: in the user's branches, not entered by the user,
     * oldest first; `submittedBefore` keeps those saved before that instant, `search` matches the number.
     * `value` is the value at cost of the lines (Σ |quantity| × estimated unit cost, per line to the cent).
     *
     * @return list<array{id: string, number: string, reason: string, value: string, branch_id: string, store_id: string, created_by: ?string, created_at: string, line_count: int}>
     */
    public function forApprover(TenantUser $user, ?string $search = null, ?CarbonInterface $submittedBefore = null): array;
}
