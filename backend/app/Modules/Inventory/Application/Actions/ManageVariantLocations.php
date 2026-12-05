<?php

namespace App\Modules\Inventory\Application\Actions;

use App\Modules\Inventory\Application\Services\StoreAccess;
use App\Modules\Inventory\Infrastructure\Models\StorageLocation;
use App\Modules\Inventory\Infrastructure\Models\VariantLocation;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * SC7: home locations of variants per store — replace one variant's set (one primary, the
 * rest overflow) or assign one location to many variants (primary when the variant has none
 * in that store, else overflow). Assignments share-lock the locations they use, so a location
 * cannot be deleted under them.
 */
class ManageVariantLocations
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly StoreAccess $storeAccess,
        private readonly ProductDirectory $products,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  list<array{location_id: string, is_primary?: ?bool}>  $locations  in order; none primary = the first is
     * @return Collection<int, VariantLocation> the new set, primary first
     */
    public function replace(TenantUser $actor, string $variantId, string $storeId, array $locations): Collection
    {
        $organizationId = $this->tenant->requireOrganization();
        $store = $this->storeAccess->require($actor, $storeId);
        $this->requireVariants($organizationId, [$variantId], 'variant_id');
        $locations = array_values($locations);
        $ids = array_column($locations, 'location_id');
        if (count(array_unique(array_map('strtolower', $ids))) !== count($ids)) {
            throw ValidationException::withMessages(['locations' => ['A location is listed twice.']]);
        }
        $primaries = array_keys(array_filter($locations, fn (array $l) => (bool) ($l['is_primary'] ?? false)));
        if (count($primaries) > 1) {
            throw ValidationException::withMessages(['locations' => ['Only one location can be the primary one.']]);
        }
        $primary = $primaries[0] ?? 0;

        return $this->retryable(fn () => DB::transaction(function () use ($organizationId, $store, $variantId, $locations, $ids, $primary) {
            $current = VariantLocation::query()->where('store_id', $store['id'])->where('variant_id', $variantId)->lockForUpdate()->get();
            $found = $this->lockLocations($store['id'], $ids);
            foreach ($locations as $i => $l) {
                $location = $found->get(strtolower($l['location_id']));
                if ($location === null) {
                    throw ValidationException::withMessages(["locations.{$i}.location_id" => ['This location does not exist in the store.']]);
                }
                // An inactive location may stay where it is, but cannot be newly assigned.
                if (! $location->is_active && ! $current->contains('location_id', $location->id)) {
                    throw ValidationException::withMessages(["locations.{$i}.location_id" => [__('Location :code is inactive.', ['code' => $location->code])]]);
                }
            }

            VariantLocation::query()->whereKey($current->modelKeys())->delete();
            $saved = collect();
            foreach ($locations as $i => $l) {
                $saved->push(VariantLocation::query()->create([
                    'organization_id' => $organizationId,
                    'store_id' => $store['id'],
                    'variant_id' => $variantId,
                    'location_id' => $found->get(strtolower($l['location_id']))->id,
                    'is_primary' => $i === $primary,
                    'sort' => $i,
                ]));
            }
            // Location ids, primary first.
            $this->audit->record('variant_locations.saved', context: [
                'store_id' => $store['id'],
                'variant_id' => $variantId,
                'old' => $current->sortByDesc('is_primary')->pluck('location_id')->values()->all(),
                'new' => $saved->sortByDesc('is_primary')->pluck('location_id')->values()->all(),
            ]);

            return $saved->sortByDesc('is_primary')->values();
        }));
    }

    /**
     * @param  list<string>  $variantIds
     * @return array{primary: int, overflow: int, skipped: int}
     */
    public function bulkAssign(TenantUser $actor, string $storeId, string $locationId, array $variantIds): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $store = $this->storeAccess->require($actor, $storeId);
        $variantIds = array_values(array_unique(array_map('strtolower', $variantIds)));
        $this->requireVariants($organizationId, $variantIds, 'variant_ids');

        return DB::transaction(function () use ($organizationId, $store, $locationId, $variantIds) {
            $location = $this->lockLocations($store['id'], [$locationId])->first();
            if ($location === null) {
                throw ValidationException::withMessages(['location_id' => ['This location does not exist in the store.']]);
            }
            if (! $location->is_active) {
                throw ValidationException::withMessages(['location_id' => [__('Location :code is inactive.', ['code' => $location->code])]]);
            }

            $counts = ['primary' => 0, 'overflow' => 0, 'skipped' => 0];
            $now = now();
            $sorts = VariantLocation::query()->where('store_id', $store['id'])->whereIn('variant_id', $variantIds)
                ->groupBy('variant_id')->selectRaw('variant_id, MAX(sort) as sort')->pluck('sort', 'variant_id');
            foreach ($variantIds as $variantId) {
                $row = fn (bool $primary) => [
                    'id' => (string) Str::uuid7(),
                    'organization_id' => $organizationId,
                    'store_id' => $store['id'],
                    'variant_id' => $variantId,
                    'location_id' => $location->id,
                    'is_primary' => $primary,
                    'sort' => $primary ? 0 : (int) ($sorts[$variantId] ?? 0) + 1,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                // ON CONFLICT DO NOTHING: the primary insert loses to an existing primary (partial
                // unique index) or to this location already being a home of the variant.
                if (DB::table('variant_locations')->insertOrIgnore($row(true)) === 1) {
                    $counts['primary']++;
                } elseif (DB::table('variant_locations')->insertOrIgnore($row(false)) === 1) {
                    $counts['overflow']++;
                } else {
                    $counts['skipped']++;
                }
            }
            $this->audit->record('variant_locations.bulk_assigned', $location, context: ['store_id' => $store['id'], 'code' => $location->code] + $counts);

            return $counts;
        });
    }

    /**
     * Locations of the store among the ids, share-locked, keyed by lower-case id.
     *
     * @param  list<string>  $ids
     * @return Collection<string, StorageLocation>
     */
    private function lockLocations(string $storeId, array $ids): Collection
    {
        $ids = array_values(array_filter(array_map('strtolower', $ids), fn (string $id) => Str::isUuid($id)));
        if ($ids === []) {
            return collect();
        }

        return StorageLocation::query()->where('store_id', $storeId)->whereKey($ids)->sharedLock()->get()
            ->keyBy(fn (StorageLocation $l) => strtolower($l->id));
    }

    /**
     * @param  list<string>  $variantIds
     */
    private function requireVariants(string $organizationId, array $variantIds, string $field): void
    {
        $known = array_map('strtolower', array_keys($this->products->variants($organizationId, $variantIds)));
        if (count(array_diff(array_map('strtolower', $variantIds), $known)) > 0) {
            throw ValidationException::withMessages([$field => [$field === 'variant_id' ? 'This product does not exist.' : 'A selected product does not exist.']]);
        }
    }

    /**
     * Two saves of the same variant at once: the loser gets a 409 to reload.
     *
     * @template T
     *
     * @param  callable(): T  $write
     * @return T
     */
    private function retryable(callable $write): mixed
    {
        try {
            return $write();
        } catch (UniqueConstraintViolationException) {
            throw new BusinessRuleViolation('LOCATIONS_CHANGED', 'The locations of this product were changed at the same time: reload and try again.', [], 409);
        }
    }
}
