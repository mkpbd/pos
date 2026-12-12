<?php

namespace App\Modules\Shipping\Application\Contracts;

/**
 * BD3: the pickup points (stores shoppers collect from) for the Orders module. Tenant-scoped
 * through the current organization.
 */
interface PickupPointDirectory
{
    /**
     * A pickup point by id (active or not), or null when unknown.
     *
     * @return array{id: string, store_id: string, name: string, instructions: ?string, is_active: bool}|null
     */
    public function find(string $pickupPointId): ?array;

    /**
     * Active pickup points for the storefront, in display order, with the branch's address
     * and phone.
     *
     * @return list<array{id: string, store_id: string, name: string, instructions: ?string, branch: array{name: string, address: ?string, phone: ?string}}>
     */
    public function activeForStorefront(): array;
}
