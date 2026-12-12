<?php

namespace App\Modules\Shipping\Infrastructure;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shipping\Application\Contracts\PickupPointDirectory;
use App\Modules\Shipping\Infrastructure\Models\PickupPoint;

class EloquentPickupPointDirectory implements PickupPointDirectory
{
    public function __construct(private readonly BranchDirectory $branches, private readonly TenantContext $tenant) {}

    public function find(string $pickupPointId): ?array
    {
        if (preg_match('/^[0-9a-f-]{36}$/i', $pickupPointId) !== 1) {
            return null;
        }
        $point = PickupPoint::query()->find($pickupPointId);

        return $point === null ? null : [
            'id' => $point->id,
            'store_id' => $point->store_id,
            'name' => $point->name,
            'instructions' => $point->instructions,
            'is_active' => $point->is_active,
        ];
    }

    public function activeForStorefront(): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $points = PickupPoint::query()->where('is_active', true)->orderBy('sort_order')->orderBy('name')->get();
        $stores = $this->branches->storeSummaries($organizationId, $points->pluck('store_id')->all());

        $result = [];
        foreach ($points as $point) {
            // A pickup point of a closed store or branch is not offered.
            $store = $this->branches->store($point->store_id, $organizationId);
            if ($store === null || ! $store['is_active'] || ! $store['branch_is_active']) {
                continue;
            }
            $branch = $this->branches->profile($store['branch_id'], $organizationId);
            $result[] = [
                'id' => $point->id,
                'store_id' => $point->store_id,
                'name' => $point->name,
                'instructions' => $point->instructions,
                'branch' => [
                    'name' => $branch['name'] ?? ($stores[$point->store_id]['branch_name'] ?? ''),
                    'address' => $branch['address'] ?? null,
                    'phone' => $branch['phone'] ?? null,
                ],
            ];
        }

        return $result;
    }
}
