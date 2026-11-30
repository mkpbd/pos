<?php

namespace App\Modules\Inventory\Application\Services;

use App\Modules\Inventory\Infrastructure\Models\StorageLocation;
use App\Modules\Inventory\Infrastructure\Models\VariantLocation;

/**
 * SC7: the home locations of variants in one store — the primary location and the overflow
 * ones — for put-away lists, stocktakes and shelf labels. Inactive locations are left out.
 * Lists that follow the walking order sort with {@see self::compare()}.
 */
class LocationHomes
{
    /**
     * Keyed by variant id; variants without a home are left out.
     *
     * @param  list<string>  $variantIds
     * @return array<string, array{primary: ?array{id: string, code: string, name: ?string, zone: ?string, sort_order: int}, overflow: list<array{id: string, code: string, name: ?string, zone: ?string, sort_order: int}>}>
     */
    public function forStore(string $storeId, array $variantIds): array
    {
        $variantIds = array_values(array_unique(array_filter($variantIds)));
        if ($variantIds === []) {
            return [];
        }

        $rows = VariantLocation::query()
            ->join('storage_locations as loc', 'loc.id', '=', 'variant_locations.location_id')
            ->where('variant_locations.store_id', $storeId)
            ->whereIn('variant_locations.variant_id', $variantIds)
            ->where('loc.is_active', true)
            ->orderByDesc('variant_locations.is_primary')->orderBy('variant_locations.sort')->orderBy('loc.sort_order')->orderByRaw('lower(loc.code)')
            ->get(['variant_locations.variant_id', 'variant_locations.is_primary', 'loc.id', 'loc.code', 'loc.name', 'loc.zone', 'loc.sort_order']);

        $homes = [];
        foreach ($rows as $row) {
            $location = ['id' => $row->id, 'code' => $row->code, 'name' => $row->name, 'zone' => $row->zone, 'sort_order' => (int) $row->sort_order];
            $homes[$row->variant_id] ??= ['primary' => null, 'overflow' => []];
            if ($row->is_primary) {
                $homes[$row->variant_id]['primary'] = $location;
            } else {
                $homes[$row->variant_id]['overflow'][] = $location;
            }
        }

        return $homes;
    }

    /**
     * Variant ids homed (primary or overflow) at any of the given locations of the store.
     *
     * @param  list<string>  $locationIds
     * @return list<string>
     */
    public function variantsAt(string $storeId, array $locationIds): array
    {
        return VariantLocation::query()->where('store_id', $storeId)->whereIn('location_id', $locationIds)
            ->distinct()->pluck('variant_id')->all();
    }

    /**
     * Walking order: by sort order, then code; no location last.
     *
     * @param  array{code: string, sort_order: int}|null  $a
     * @param  array{code: string, sort_order: int}|null  $b
     */
    public static function compare(?array $a, ?array $b): int
    {
        if ($a === null || $b === null) {
            return ($a === null) <=> ($b === null);
        }

        return [$a['sort_order'], mb_strtolower($a['code'])] <=> [$b['sort_order'], mb_strtolower($b['code'])];
    }

    /**
     * @return array{id: string, code: string, name: ?string, zone: ?string, sort_order: int}
     */
    public static function summary(StorageLocation $location): array
    {
        return ['id' => $location->id, 'code' => $location->code, 'name' => $location->name, 'zone' => $location->zone, 'sort_order' => $location->sort_order];
    }
}
