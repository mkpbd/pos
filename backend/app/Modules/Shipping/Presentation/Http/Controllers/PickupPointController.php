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
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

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
     * OS-02: 403 when the store is in a branch the user cannot access (its pickup orders belong to it).
     */
    public function store(Request $request, ManagePickupPoints $points): JsonResponse
    {
        $data = $this->data($request, true);
        $this->assertStoreAccess($request, $data['store_id']);

        return ApiResponse::created($this->present([$points->create($data)])[0]);
    }

    /**
     * Change a pickup point
     *
     * Any subset of the fields. OS-02: 403 unless the user can access the branch of the current
     * store and, when `store_id` changes, of the new one.
     */
    public function update(Request $request, PickupPoint $pickupPoint, ManagePickupPoints $points): JsonResponse
    {
        $data = $this->data($request, false);
        $this->assertStoreAccess($request, $pickupPoint->store_id);
        if (isset($data['store_id'])) {
            $this->assertStoreAccess($request, $data['store_id']);
        }

        return ApiResponse::success($this->present([$points->update($pickupPoint, $data)])[0]);
    }

    /**
     * Delete a pickup point
     *
     * Only pickup points no order was placed for (422 `IN_USE`; deactivate those instead). OS-02: 403
     * unless the user can access the store's branch.
     */
    public function destroy(Request $request, PickupPoint $pickupPoint, ManagePickupPoints $points): JsonResponse
    {
        $this->assertStoreAccess($request, $pickupPoint->store_id);
        $points->delete($pickupPoint);

        return ApiResponse::noContent();
    }

    /**
     * @return array<string, mixed>
     */
    /**
     * OS-02: a pickup point's orders belong to its store's branch, so only users of that branch
     * may set one up there. An unknown store is left to ManagePickupPoints (its own error).
     */
    private function assertStoreAccess(Request $request, string $storeId): void
    {
        $store = $this->branches->store(strtolower($storeId), $this->tenant->requireOrganization());
        if ($store !== null && ! $request->user()->canAccessBranch($store['branch_id'])) {
            throw new AccessDeniedHttpException('This store is in a branch you cannot access.');
        }
    }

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
