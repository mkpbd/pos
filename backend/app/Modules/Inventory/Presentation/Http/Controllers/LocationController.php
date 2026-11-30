<?php

namespace App\Modules\Inventory\Presentation\Http\Controllers;

use App\Modules\Inventory\Application\Actions\ManageStorageLocations;
use App\Modules\Inventory\Application\Actions\ManageVariantLocations;
use App\Modules\Inventory\Infrastructure\Models\StorageLocation;
use App\Modules\Inventory\Infrastructure\Models\VariantLocation;
use App\Modules\Inventory\Presentation\Http\Support\InventoryPresenter;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * SC7: shelf / bin locations of a store and the home locations of variants.
 */
class LocationController
{
    private const CODE = ['string', 'max:30', 'regex:/^[A-Za-z0-9][A-Za-z0-9._\/-]*$/'];

    public function __construct(
        private readonly ManageStorageLocations $locations,
        private readonly InventoryPresenter $presenter,
    ) {}

    /**
     * Storage locations of a store
     *
     * In walking order (sort order, then code), each with `products_count` (variants homed
     * there, primary or overflow). Filters: `is_active`, `zone`, `search` (code or name).
     */
    public function index(Request $request, string $store): JsonResponse
    {
        $request->validate([
            'is_active' => ['sometimes', 'boolean'],
            'zone' => ['sometimes', 'string', 'max:30'],
            'search' => ['sometimes', 'nullable', 'string', 'max:100'],
        ]);
        $found = $this->locations->visibleStore($this->user($request), $store);
        $search = trim((string) $request->query('search', ''));

        $rows = StorageLocation::query()->where('store_id', $found['id'])
            ->when($request->has('is_active'), fn (Builder $q) => $q->where('is_active', $request->boolean('is_active')))
            ->when($request->query('zone'), fn (Builder $q, string $zone) => $q->whereRaw('lower(zone) = ?', [mb_strtolower($zone)]))
            ->when($search !== '', fn (Builder $q) => $q->where(fn (Builder $w) => $w->where('code', 'ilike', '%'.addcslashes($search, '%_\\').'%')->orWhere('name', 'ilike', '%'.addcslashes($search, '%_\\').'%')))
            ->orderBy('sort_order')->orderByRaw('lower(code)')
            ->limit(5000)
            ->get();
        $counts = VariantLocation::query()->whereIn('location_id', $rows->modelKeys())
            ->groupBy('location_id')->selectRaw('location_id, COUNT(DISTINCT variant_id) as products')->pluck('products', 'location_id');

        return ApiResponse::success($rows->map(fn (StorageLocation $l) => self::present($l, (int) ($counts[$l->id] ?? 0)))->values());
    }

    /**
     * New storage location
     *
     * `{code, name?, zone?, sort_order? (default: after the last), is_active?}`; codes are unique
     * per store ignoring case.
     */
    public function store(Request $request, string $store): JsonResponse
    {
        $data = $request->validate([
            'code' => ['required', ...self::CODE],
            'name' => ['sometimes', 'nullable', 'string', 'max:100'],
            'zone' => ['sometimes', 'nullable', 'string', 'max:30'],
            'sort_order' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:1000000'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        return ApiResponse::created(self::present($this->locations->create($this->user($request), $store, $data), 0));
    }

    public function update(Request $request, string $store, string $location): JsonResponse
    {
        $model = $this->find($store, $location);
        $data = $request->validate([
            'code' => ['sometimes', ...self::CODE],
            'name' => ['sometimes', 'nullable', 'string', 'max:100'],
            'zone' => ['sometimes', 'nullable', 'string', 'max:30'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:1000000'],
            'is_active' => ['sometimes', 'boolean'],
        ]);
        $saved = $this->locations->update($this->user($request), $model, $data);

        return ApiResponse::success(self::present($saved, VariantLocation::query()->where('location_id', $saved->id)->distinct()->count('variant_id')));
    }

    /**
     * Delete a storage location
     *
     * Deleted when no variant is homed there; otherwise deactivated. Returns
     * `{deleted: bool, location: {...}|null}`.
     */
    public function destroy(Request $request, string $store, string $location): JsonResponse
    {
        $model = $this->find($store, $location);
        $deleted = $this->locations->delete($this->user($request), $model);

        return ApiResponse::success([
            'deleted' => $deleted,
            'location' => $deleted ? null : self::present($model, VariantLocation::query()->where('location_id', $model->id)->distinct()->count('variant_id')),
        ]);
    }

    /**
     * Generate storage locations
     *
     * `{prefix?, aisles: [from, to], shelves: [from, to], levels?: [from, to], zone?}` → codes
     * `{prefix}-{aisle}-{shelf}[-{level}]`, numbers zero-padded to 2 digits (`A-01-03`), at most
     * 500 at once. Codes the store already has are skipped. Returns `{created: [...], skipped: [codes]}`.
     */
    public function generate(Request $request, string $store): JsonResponse
    {
        $range = fn (string $field, bool $required) => [
            $field => [$required ? 'required' : 'sometimes', ...($required ? [] : ['nullable']), 'array', 'size:2'],
            "{$field}.0" => ["required_with:{$field}", 'integer', 'min:0', 'max:999'],
            "{$field}.1" => ["required_with:{$field}", 'integer', 'min:0', 'max:999', "gte:{$field}.0"],
        ];
        $data = $request->validate([
            'prefix' => ['sometimes', 'nullable', 'string', 'max:10', 'regex:/^[A-Za-z0-9]+$/'],
            'zone' => ['sometimes', 'nullable', 'string', 'max:30'],
            ...$range('aisles', true),
            ...$range('shelves', true),
            ...$range('levels', false),
        ]);
        $result = $this->locations->generate($this->user($request), $store, $data);

        return ApiResponse::created([
            'created' => array_map(fn (StorageLocation $l) => self::present($l, 0), $result['created']),
            'skipped' => $result['skipped'],
        ]);
    }

    /**
     * Home locations
     *
     * Filters (at least one): `store_id`, `variant_id`, `location_id`. Rows of stores in the
     * user's branches, primary first.
     */
    public function variantLocations(Request $request): JsonResponse
    {
        $request->validate([
            'store_id' => ['required_without_all:variant_id,location_id', 'uuid'],
            'variant_id' => ['sometimes', 'uuid'],
            'location_id' => ['sometimes', 'uuid'],
        ]);
        $user = $this->user($request);
        if ($request->query('store_id')) {
            $this->locations->visibleStore($user, (string) $request->query('store_id'));
        }

        $rows = VariantLocation::query()
            ->when($request->query('store_id'), fn (Builder $q, string $id) => $q->where('store_id', $id))
            ->when($request->query('variant_id'), fn (Builder $q, string $id) => $q->where('variant_id', $id))
            ->when($request->query('location_id'), fn (Builder $q, string $id) => $q->where('location_id', $id))
            ->orderBy('store_id')->orderBy('variant_id')->orderByDesc('is_primary')->orderBy('sort')
            ->limit(5000)
            ->get();

        return ApiResponse::success($this->presentHomes($rows, $user));
    }

    /**
     * Set a variant's home locations in a store
     *
     * `{store_id, locations: [{location_id, is_primary?}]}` replaces the set (empty clears it).
     * One primary at most; none marked = the first is primary.
     */
    public function saveVariantLocations(Request $request, string $variant, ManageVariantLocations $homes): JsonResponse
    {
        if (! Str::isUuid($variant)) {
            throw new NotFoundHttpException;
        }
        $data = $request->validate([
            'store_id' => ['required', 'uuid'],
            'locations' => ['present', 'array', 'max:20'],
            'locations.*.location_id' => ['required', 'uuid'],
            'locations.*.is_primary' => ['sometimes', 'boolean'],
        ]);
        $user = $this->user($request);
        $saved = $homes->replace($user, $variant, $data['store_id'], $data['locations']);

        return ApiResponse::success($this->presentHomes($saved, $user));
    }

    /**
     * Assign a location to many variants
     *
     * `{store_id, location_id, variant_ids: [] (up to 500)}`: primary where the variant has none in
     * the store, else overflow; already there = skipped. Returns `{primary, overflow, skipped}` counts.
     */
    public function bulkAssign(Request $request, ManageVariantLocations $homes): JsonResponse
    {
        $data = $request->validate([
            'store_id' => ['required', 'uuid'],
            'location_id' => ['required', 'uuid'],
            'variant_ids' => ['required', 'array', 'min:1', 'max:500'],
            'variant_ids.*' => ['required', 'uuid'],
        ]);

        return ApiResponse::success($homes->bulkAssign($this->user($request), $data['store_id'], $data['location_id'], $data['variant_ids']));
    }

    /**
     * @param  Collection<int, VariantLocation>  $rows
     * @return list<array<string, mixed>>
     */
    private function presentHomes(Collection $rows, TenantUser $user): array
    {
        $lookups = $this->presenter->lookups($rows->pluck('variant_id')->all(), $rows->pluck('store_id')->unique()->values()->all());
        $locations = StorageLocation::query()->whereKey($rows->pluck('location_id')->unique()->values()->all())->get()->keyBy('id');

        return $rows
            ->filter(fn (VariantLocation $r) => isset($lookups['stores'][$r->store_id]) && $user->canAccessBranch($lookups['stores'][$r->store_id]['branch_id']))
            ->map(fn (VariantLocation $r) => [
                'id' => $r->id,
                'store' => $lookups['stores'][$r->store_id],
                'variant' => InventoryPresenter::variant($lookups['variants'][$r->variant_id] ?? null),
                'location' => ($l = $locations->get($r->location_id)) === null ? null : [
                    'id' => $l->id, 'code' => $l->code, 'name' => $l->name, 'zone' => $l->zone, 'sort_order' => $l->sort_order, 'is_active' => $l->is_active,
                ],
                'is_primary' => $r->is_primary,
                'sort' => $r->sort,
            ])->values()->all();
    }

    private function find(string $store, string $location): StorageLocation
    {
        if (! Str::isUuid($store) || ! Str::isUuid($location)) {
            throw new NotFoundHttpException;
        }

        return StorageLocation::query()->where('store_id', $store)->whereKey($location)->firstOrFail();
    }

    /**
     * @return array<string, mixed>
     */
    private static function present(StorageLocation $l, int $products): array
    {
        return [
            'id' => $l->id,
            'store_id' => $l->store_id,
            'code' => $l->code,
            'name' => $l->name,
            'zone' => $l->zone,
            'sort_order' => $l->sort_order,
            'is_active' => $l->is_active,
            'products_count' => $products,
            'updated_at' => $l->updated_at?->toIso8601String(),
        ];
    }

    private function user(Request $request): TenantUser
    {
        /** @var TenantUser */
        return $request->user();
    }
}
