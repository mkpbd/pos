<?php

namespace App\Modules\Products\Application\Contracts;

use App\Modules\Shared\Application\Contracts\TenantUser;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Query\Builder;
use Illuminate\Validation\ValidationException;

/**
 * P1a: what the variant grid needs from inventory, declared here and implemented by the
 * Inventory module (which already depends on Products), so stock only ever changes through
 * Inventory's own use cases. Without Inventory, `NoVariantStock` reports no stock.
 */
interface VariantStock
{
    /**
     * Stock per variant at the active stores of the branches the user may access, or null
     * when the user may not view stock. Quantities are decimal strings with 3 decimals.
     *
     * @param  list<string>  $variantIds
     * @return array<string, array{total: string, by_store: list<array{store_id: string, branch_id: string, quantity: string}>}>|null
     */
    public function levels(TenantUser $user, array $variantIds): ?array;

    /**
     * UX2: the same totals as `levels()` as a sub-query (`variant_id`, `quantity`) for filtering
     * lists, or null when the user may not view stock. Variants that never had stock have no row.
     */
    public function totals(TenantUser $user): ?Builder;

    /**
     * The given variants that have stock history (any ledger movement).
     *
     * @param  list<string>  $variantIds
     * @return list<string>
     */
    public function withHistory(string $organizationId, array $variantIds): array;

    /**
     * Posts opening stock (a stock adjustment with reason "opening") inside the caller's
     * transaction, valued at each variant's purchase price; returns the adjustment number.
     *
     * @param  array<string, string>  $quantities  variant id => positive quantity
     *
     * @throws AuthorizationException when the user may not adjust stock
     * @throws ValidationException keyed `store_id` or `lines.{index}.{field}` (index in $quantities order)
     */
    public function postOpening(TenantUser $actor, string $storeId, array $quantities, string $note): string;

    /**
     * SC7: the code of each variant's primary location in the store (shelf labels); variants
     * without one are left out, and so is everything when the user may not access the store.
     *
     * @param  list<string>  $variantIds
     * @return array<string, string> variant id => location code
     */
    public function locationCodes(TenantUser $user, string $storeId, array $variantIds): array;

    /**
     * SC9: the weighted average cost (4 dp) of each variant's stock on hand — across the
     * organization, or in one store — keyed by variant id; '0.0000' without stock on hand.
     *
     * @param  list<string>  $variantIds
     * @return array<string, string>
     *
     * @throws ValidationException keyed `store_id` when the store is unknown or not accessible
     */
    public function averageCosts(TenantUser $user, array $variantIds, ?string $storeId = null): array;
}
