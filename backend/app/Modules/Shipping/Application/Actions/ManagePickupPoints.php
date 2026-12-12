<?php

namespace App\Modules\Shipping\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Persistence\ReferentialIntegrity;
use App\Modules\Shipping\Infrastructure\Models\PickupPoint;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * BD3: pickup points (click & collect). One per store, of an active store of the
 * organization (`store_id` field error otherwise; `PICKUP_POINT_EXISTS` for a second one of
 * the same store). A pickup point an order was placed for cannot be deleted (`IN_USE`, from
 * the restricting foreign key) — deactivate it instead.
 */
class ManagePickupPoints
{
    private const FIELDS = ['store_id', 'name', 'instructions', 'is_active', 'sort_order'];

    public function __construct(
        private readonly AuditTrail $audit,
        private readonly BranchDirectory $branches,
        private readonly TenantContext $tenant,
    ) {}

    /**
     * @param  array{store_id: string, name: string, instructions?: ?string, is_active?: bool, sort_order?: int}  $data
     */
    public function create(array $data): PickupPoint
    {
        $this->assertStore((string) $data['store_id']);

        return DB::transaction(function () use ($data) {
            if (PickupPoint::query()->where('store_id', $data['store_id'])->exists()) {
                throw new BusinessRuleViolation('PICKUP_POINT_EXISTS', 'This store already has a pickup point.', ['store_id' => $data['store_id']]);
            }
            $point = PickupPoint::query()->create($this->attributes($data));
            $this->audit->record('pickup_point.created', $point, new: $point->only(self::FIELDS));

            return $point;
        });
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function update(PickupPoint $point, array $data): PickupPoint
    {
        if (isset($data['store_id']) && $data['store_id'] !== $point->store_id) {
            $this->assertStore((string) $data['store_id']);
        }

        return DB::transaction(function () use ($point, $data) {
            if (isset($data['store_id']) && $data['store_id'] !== $point->store_id
                && PickupPoint::query()->where('store_id', $data['store_id'])->whereKeyNot($point->id)->exists()) {
                throw new BusinessRuleViolation('PICKUP_POINT_EXISTS', 'This store already has a pickup point.', ['store_id' => $data['store_id']]);
            }
            $before = $point->only(self::FIELDS);
            $point->fill($this->attributes($data))->save();
            [$old, $new] = Changes::between($before, $point->only(self::FIELDS));
            if ($new !== []) {
                $this->audit->record('pickup_point.updated', $point, $old, $new);
            }

            return $point;
        });
    }

    public function delete(PickupPoint $point): void
    {
        DB::transaction(function () use ($point) {
            ReferentialIntegrity::deleteOrFail($point, 'pickup point');
            $this->audit->record('pickup_point.deleted', $point, old: $point->only(['name', 'store_id']));
        });
    }

    private function assertStore(string $storeId): void
    {
        $store = $this->branches->store($storeId, $this->tenant->requireOrganization());
        if ($store === null || ! $store['is_active'] || ! $store['branch_is_active']) {
            throw ValidationException::withMessages(['store_id' => ['Choose an active store.']]);
        }
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function attributes(array $data): array
    {
        $attributes = array_intersect_key($data, array_flip(self::FIELDS));
        foreach (['name', 'instructions'] as $text) {
            if (array_key_exists($text, $attributes) && is_string($attributes[$text])) {
                $attributes[$text] = trim($attributes[$text]);
                if ($text !== 'name' && $attributes[$text] === '') {
                    $attributes[$text] = null;
                }
            }
        }

        return $attributes;
    }
}
