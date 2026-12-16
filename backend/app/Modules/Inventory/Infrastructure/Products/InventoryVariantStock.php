<?php

namespace App\Modules\Inventory\Infrastructure\Products;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Inventory\Application\Actions\PostStockAdjustment;
use App\Modules\Inventory\Application\Services\LocationHomes;
use App\Modules\Inventory\Domain\AdjustmentReason;
use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\Inventory\Infrastructure\Models\StockMovement;
use App\Modules\Products\Application\Contracts\VariantStock;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * P1a: Inventory's side of the product variant grid. Opening stock goes through the regular
 * stock adjustment use case (store access, line rules, ledger, audit).
 */
class InventoryVariantStock implements VariantStock
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
        private readonly PostStockAdjustment $adjust,
        private readonly LocationHomes $homes,
    ) {}

    public function levels(TenantUser $user, array $variantIds): ?array
    {
        $stores = $this->visibleStores($user);
        if ($stores === null) {
            return null;
        }

        $result = [];
        foreach ($variantIds as $id) {
            $result[$id] = ['total' => '0.000', 'by_store' => []];
        }
        if ($stores === [] || $variantIds === []) {
            return $result;
        }

        $quantities = [];
        StockLevel::query()
            ->whereIn('variant_id', $variantIds)
            ->whereIn('store_id', array_column($stores, 'id'))
            ->get(['variant_id', 'store_id', 'quantity'])
            ->each(function (StockLevel $l) use (&$quantities) {
                $quantities[$l->variant_id][$l->store_id] = Decimal::add($quantities[$l->variant_id][$l->store_id] ?? '0', $l->quantity, 3);
            });

        foreach ($variantIds as $id) {
            $total = '0.000';
            foreach ($stores as $store) {
                $quantity = $quantities[$id][$store['id']] ?? '0.000';
                $total = Decimal::add($total, $quantity, 3);
                $result[$id]['by_store'][] = ['store_id' => $store['id'], 'branch_id' => $store['branch_id'], 'quantity' => $quantity];
            }
            $result[$id]['total'] = $total;
        }

        return $result;
    }

    public function totals(TenantUser $user): ?Builder
    {
        $stores = $this->visibleStores($user);

        return $stores === null ? null : DB::table('stock_levels')
            ->where('organization_id', $this->tenant->requireOrganization())
            ->whereIn('store_id', array_column($stores, 'id'))
            ->groupBy('variant_id')
            ->select(['variant_id', DB::raw('SUM(quantity) as quantity')]);
    }

    /**
     * The active stores of the branches the user may access; null when they may not view stock.
     *
     * @return list<array<string, mixed>>|null
     */
    private function visibleStores(TenantUser $user): ?array
    {
        if (! $user instanceof Authenticatable || ! Gate::forUser($user)->allows('inventory.view')) {
            return null;
        }

        return array_values(array_filter(
            $this->branches->activeStores($this->tenant->requireOrganization()),
            fn (array $s) => $user->canAccessBranch($s['branch_id']),
        ));
    }

    public function withHistory(string $organizationId, array $variantIds): array
    {
        if ($variantIds === []) {
            return [];
        }

        return StockMovement::query()->withoutGlobalScope('organization')
            ->where('organization_id', $organizationId)
            ->whereIn('variant_id', $variantIds)
            ->distinct()
            ->pluck('variant_id')
            ->values()
            ->all();
    }

    public function postOpening(TenantUser $actor, string $storeId, array $quantities, string $note): string
    {
        if (! $actor instanceof Authenticatable || ! Gate::forUser($actor)->allows('inventory.adjust')) {
            throw new AuthorizationException('You may not record stock.');
        }

        $adjustment = ($this->adjust)($actor, [
            'store_id' => $storeId,
            'reason' => AdjustmentReason::Opening->value,
            'note' => $note,
            'lines' => array_map(fn (string $id, string $qty) => ['variant_id' => $id, 'quantity' => $qty], array_keys($quantities), array_values($quantities)),
        ]);

        return $adjustment->number;
    }

    public function locationCodes(TenantUser $user, string $storeId, array $variantIds): array
    {
        $store = $this->branches->store($storeId, $this->tenant->requireOrganization());
        if ($store === null || ! $user->canAccessBranch($store['branch_id'])) {
            return [];
        }

        return array_filter(array_map(fn (array $home) => $home['primary']['code'] ?? null, $this->homes->forStore($store['id'], $variantIds)));
    }

    public function averageCosts(TenantUser $user, array $variantIds, ?string $storeId = null): array
    {
        if ($storeId !== null) {
            $store = $this->branches->store($storeId, $this->tenant->requireOrganization());
            if ($store === null || ! $user->canAccessBranch($store['branch_id'])) {
                throw ValidationException::withMessages(['store_id' => ['The selected store does not exist.']]);
            }
        }

        $totals = [];
        if ($variantIds !== []) {
            StockLevel::query()
                ->whereIn('variant_id', $variantIds)
                ->where('quantity', '>', 0)
                ->when($storeId, fn ($q, string $id) => $q->where('store_id', $id))
                ->get(['variant_id', 'quantity', 'average_cost'])
                ->each(function (StockLevel $l) use (&$totals) {
                    [$quantity, $value] = $totals[$l->variant_id] ?? ['0', '0'];
                    $totals[$l->variant_id] = [Decimal::add($quantity, $l->quantity, 3), Decimal::add($value, Decimal::mul($l->quantity, $l->average_cost, 8), 8)];
                });
        }

        $result = [];
        foreach ($variantIds as $id) {
            $result[$id] = isset($totals[$id]) ? Decimal::div($totals[$id][1], $totals[$id][0], 4) : '0.0000';
        }

        return $result;
    }
}
