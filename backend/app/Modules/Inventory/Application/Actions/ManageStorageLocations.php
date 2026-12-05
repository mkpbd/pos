<?php

namespace App\Modules\Inventory\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Inventory\Application\Services\StoreAccess;
use App\Modules\Inventory\Infrastructure\Models\StorageLocation;
use App\Modules\Inventory\Infrastructure\Models\VariantLocation;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Support\StaffActor;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * SC7: shelf / bin locations of a store — create, edit, delete (deactivate while a variant is
 * homed there) and bulk generation from an aisle / shelf / level pattern.
 */
class ManageStorageLocations
{
    public const MAX_GENERATED = 500;

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly StoreAccess $storeAccess,
        private readonly BranchDirectory $branches,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * A store of the organization in a branch the user may access (404 otherwise); inactive
     * stores can still be read.
     *
     * @return array{id: string, code: string, name: string, branch_id: string}
     */
    public function visibleStore(TenantUser $user, string $storeId): array
    {
        $store = Str::isUuid($storeId) ? $this->branches->store($storeId, $this->tenant->requireOrganization()) : null;
        if ($store === null || ! $user->canAccessBranch($store['branch_id'])) {
            throw new NotFoundHttpException('Store not found.');
        }

        return $store;
    }

    /**
     * @param  array{code: string, name?: ?string, zone?: ?string, sort_order?: ?int, is_active?: ?bool}  $data
     */
    public function create(TenantUser $actor, string $storeId, array $data): StorageLocation
    {
        $store = $this->storeAccess->require($actor, $this->visibleStore($actor, $storeId)['id']);
        $code = trim($data['code']);
        $this->assertCodeFree($store['id'], $code);

        return $this->unique(fn () => DB::transaction(function () use ($store, $code, $data) {
            $location = StorageLocation::query()->create([
                'organization_id' => $this->tenant->requireOrganization(),
                'store_id' => $store['id'],
                'code' => $code,
                'name' => self::text($data['name'] ?? null),
                'zone' => self::text($data['zone'] ?? null),
                'sort_order' => $data['sort_order'] ?? $this->nextSortOrder($store['id']),
                'is_active' => $data['is_active'] ?? true,
            ]);
            $this->audit->record('storage_location.created', $location, new: $location->only(['store_id', 'code', 'name', 'zone', 'sort_order', 'is_active']));

            return $location;
        }));
    }

    /**
     * @param  array{code?: string, name?: ?string, zone?: ?string, sort_order?: int, is_active?: bool}  $data
     */
    public function update(TenantUser $actor, StorageLocation $location, array $data): StorageLocation
    {
        $this->visibleStore($actor, $location->store_id);
        if (isset($data['code'])) {
            $data['code'] = trim($data['code']);
            $this->assertCodeFree($location->store_id, $data['code'], $location->id);
        }
        foreach (['name', 'zone'] as $field) {
            if (array_key_exists($field, $data)) {
                $data[$field] = self::text($data[$field]);
            }
        }

        return $this->unique(fn () => DB::transaction(function () use ($location, $data) {
            $fields = ['code', 'name', 'zone', 'sort_order', 'is_active'];
            $old = $location->only($fields);
            $location->fill(array_intersect_key($data, array_flip($fields)));
            if ($location->isDirty()) {
                $location->save();
                $changed = array_keys($location->getChanges());
                $this->audit->record('storage_location.updated', $location, old: array_intersect_key($old, array_flip($changed)), new: $location->only(array_intersect($fields, $changed)));
            }

            return $location;
        }));
    }

    /**
     * Deletes the location, or deactivates it while a variant is homed there.
     *
     * @return bool true when deleted, false when deactivated
     */
    public function delete(TenantUser $actor, StorageLocation $location): bool
    {
        $this->visibleStore($actor, $location->store_id);

        return DB::transaction(function () use ($location) {
            // Assignments take a share lock on the location, so none can slip in before the delete.
            $locked = StorageLocation::query()->whereKey($location->id)->lockForUpdate()->firstOrFail();
            if (VariantLocation::query()->where('location_id', $locked->id)->exists()) {
                if ($locked->is_active) {
                    $locked->update(['is_active' => false]);
                    $this->audit->record('storage_location.updated', $locked, old: ['is_active' => true], new: ['is_active' => false]);
                }
                $location->setRawAttributes($locked->getAttributes(), true);

                return false;
            }
            $locked->delete();
            $this->audit->record('storage_location.deleted', $locked, old: $locked->only(['store_id', 'code', 'name', 'zone', 'sort_order']));

            return true;
        });
    }

    /**
     * Codes {prefix}-{aisle}-{shelf}[-{level}] (numbers zero-padded to two digits), in walking
     * order after the store's last location. Codes the store already has are skipped.
     *
     * @param  array{prefix?: ?string, aisles: array{0: int, 1: int}, shelves: array{0: int, 1: int}, levels?: ?array{0: int, 1: int}, zone?: ?string}  $data
     * @return array{created: list<StorageLocation>, skipped: list<string>}
     */
    public function generate(TenantUser $actor, string $storeId, array $data): array
    {
        $store = $this->storeAccess->require($actor, $this->visibleStore($actor, $storeId)['id']);
        $codes = self::codes($data);
        $organizationId = $this->tenant->requireOrganization();

        return DB::transaction(function () use ($store, $codes, $data, $organizationId) {
            $existing = StorageLocation::query()->where('store_id', $store['id'])
                ->whereIn(DB::raw('lower(code)'), array_map('mb_strtolower', $codes))
                ->pluck('code')->map(fn (string $c) => mb_strtolower($c))->all();
            $skipped = array_values(array_filter($codes, fn (string $c) => in_array(mb_strtolower($c), $existing, true)));
            $sort = $this->nextSortOrder($store['id']);
            $now = now();
            $userId = StaffActor::id();
            $rows = [];
            foreach (array_values(array_diff($codes, $skipped)) as $i => $code) {
                $rows[] = [
                    'id' => (string) Str::uuid7(),
                    'organization_id' => $organizationId,
                    'store_id' => $store['id'],
                    'code' => $code,
                    'zone' => self::text($data['zone'] ?? null),
                    'sort_order' => $sort + $i * 10,
                    'is_active' => true,
                    'created_by' => $userId,
                    'updated_by' => $userId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
            // ON CONFLICT DO NOTHING: a code added by someone else meanwhile is simply not created twice.
            DB::table('storage_locations')->insertOrIgnore($rows);
            $created = StorageLocation::query()->whereKey(array_column($rows, 'id'))->orderBy('sort_order')->get();
            $this->audit->record('storage_locations.generated', context: [
                'store_id' => $store['id'],
                'created' => $created->count(),
                'skipped' => count($codes) - $created->count(),
                'from' => $codes[0],
                'to' => $codes[count($codes) - 1],
            ]);

            return ['created' => $created->all(), 'skipped' => array_values(array_diff($codes, $created->pluck('code')->all()))];
        });
    }

    /**
     * @param  array{prefix?: ?string, aisles: array{0: int, 1: int}, shelves: array{0: int, 1: int}, levels?: ?array{0: int, 1: int}}  $data
     * @return list<string>
     */
    public static function codes(array $data): array
    {
        $prefix = trim((string) ($data['prefix'] ?? ''));
        $ranges = array_values(array_filter([$data['aisles'], $data['shelves'], $data['levels'] ?? null]));
        $count = 1;
        foreach ($ranges as $range) {
            $count *= max(0, (int) $range[1] - (int) $range[0] + 1);
        }
        if ($count > self::MAX_GENERATED) {
            throw ValidationException::withMessages(['aisles' => [__('That makes :count locations: at most :max can be generated at once.', ['count' => $count, 'max' => self::MAX_GENERATED])]]);
        }

        $codes = [$prefix === '' ? [] : [$prefix]];
        foreach ($ranges as $range) {
            $next = [];
            foreach ($codes as $parts) {
                for ($n = (int) $range[0]; $n <= (int) $range[1]; $n++) {
                    $next[] = [...$parts, str_pad((string) $n, 2, '0', STR_PAD_LEFT)];
                }
            }
            $codes = $next;
        }

        return array_map(fn (array $parts) => implode('-', $parts), $codes);
    }

    private function assertCodeFree(string $storeId, string $code, ?string $exceptId = null): void
    {
        $taken = StorageLocation::query()->where('store_id', $storeId)
            ->whereRaw('lower(code) = ?', [mb_strtolower($code)])
            ->when($exceptId, fn ($q, string $id) => $q->whereKeyNot($id))
            ->exists();
        if ($taken) {
            throw ValidationException::withMessages(['code' => ['This code is already used in this store.']]);
        }
    }

    private function nextSortOrder(string $storeId): int
    {
        $max = StorageLocation::query()->where('store_id', $storeId)->max('sort_order');

        return $max === null ? 10 : (int) $max + 10;
    }

    /**
     * @template T
     *
     * @param  callable(): T  $write
     * @return T
     */
    private function unique(callable $write): mixed
    {
        try {
            return $write();
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['code' => ['This code is already used in this store.']]);
        }
    }

    private static function text(mixed $value): ?string
    {
        $value = trim((string) $value);

        return $value === '' ? null : $value;
    }
}
