<?php

namespace App\Modules\Shipping\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Shipping\Application\Actions\ManagePickupPoints;
use App\Modules\Shipping\Infrastructure\Models\PickupPoint;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * BD3: pickup points of the online store (click & collect). Reading needs `shipping.manage`
 * or `web_orders.view`; changes need `shipping.manage`.
 */
class PickupPointController
{
    public function __construct(private readonly BranchDirectory $branches, private readonly TenantContext $tenant) {}

    /**
     * Pickup points
     *
     * Every pickup point in display order (sort_order, name): `[{id, store_id, store_name,
     * branch_name, name, instructions, is_active, sort_order}]`, plus `stores` — the active
     * stores a pickup point may be added for (`[{id, code, name, branch_name}]`).
     */
    public function index(Request $request): JsonResponse
    {
        if (! $request->user()->canAny(['shipping.manage', 'web_orders.view'])) {
            throw new AuthorizationException;
        }
        $points = PickupPoint::query()->orderBy('sort_order')->orderBy('name')->get();

        return ApiResponse::success([
            'pickup_points' => $this->present($points->all()),
            'stores' => array_map(fn (array $s) => ['id' => $s['id'], 'code' => $s['code'], 'name' => $s['name'], 'branch_name' => $s['branch_name']], $this->branches->activeStores($this->tenant->requireOrganization())),
        ]);
    }

    /**
     * Add a pickup point
     *
     * `{store_id (an active store, one pickup point per store), name (≤ 60), instructions?
     * (≤ 300), is_active?, sort_order?}`. 422 `PICKUP_POINT_EXISTS` for a second one of the store.
     */
    public function store(Request $request, ManagePickupPoints $points): JsonResponse
    {
        return ApiResponse::created($this->present([$points->create($this->data($request, true))])[0]);
    }

    /**
     * Change a pickup point
     *
     * Any subset of the fields.
     */
    public function update(Request $request, PickupPoint $pickupPoint, ManagePickupPoints $points): JsonResponse
    {
        return ApiResponse::success($this->present([$points->update($pickupPoint, $this->data($request, false))])[0]);
    }

    /**
     * Delete a pickup point
     *
     * Only pickup points no order was placed for (422 `IN_USE`; deactivate those instead).
     */
    public function destroy(PickupPoint $pickupPoint, ManagePickupPoints $points): JsonResponse
    {
        $points->delete($pickupPoint);

        return ApiResponse::noContent();
    }

    /**
     * @return array<string, mixed>
     */
    private function data(Request $request, bool $creating): array
    {
        $required = $creating ? 'required' : 'sometimes';
        $data = $request->validate([
            'store_id' => [$required, 'uuid'],
            'name' => [$required, 'string', 'max:60'],
            'instructions' => ['sometimes', 'nullable', 'string', 'max:300'],
            'is_active' => ['sometimes', 'boolean'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:9999'],
        ]);
        if (array_key_exists('is_active', $data)) {
            $data['is_active'] = $request->boolean('is_active');
        }

        return $data;
    }

    /**
     * @param  list<PickupPoint>  $points
     * @return list<array<string, mixed>>
     */
    private function present(array $points): array
    {
        $stores = $this->branches->storeSummaries($this->tenant->requireOrganization(), array_map(fn (PickupPoint $p) => $p->store_id, $points));

        return array_map(fn (PickupPoint $p) => [
            'id' => $p->id,
            'store_id' => $p->store_id,
            'store_name' => $stores[$p->store_id]['name'] ?? null,
            'branch_name' => $stores[$p->store_id]['branch_name'] ?? null,
            'name' => $p->name,
            'instructions' => $p->instructions,
            'is_active' => $p->is_active,
            'sort_order' => $p->sort_order,
        ], $points);
    }
}
