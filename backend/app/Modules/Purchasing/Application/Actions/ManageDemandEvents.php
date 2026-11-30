<?php

namespace App\Modules\Purchasing\Application\Actions;

use App\Modules\Catalog\Application\Contracts\CatalogDirectory;
use App\Modules\Purchasing\Infrastructure\Models\DemandEvent;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Demand events (SC8): festival and season dates that lift the reorder forecast. Category ids
 * must be categories of the organization; an empty list is stored as null (all categories).
 */
class ManageDemandEvents
{
    private const FIELDS = ['name', 'starts_on', 'ends_on', 'uplift_percent', 'category_ids', 'notes'];

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly CatalogDirectory $catalog,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{name?: string, starts_on?: string, ends_on?: string, uplift_percent?: string, category_ids?: ?list<string>, notes?: ?string}  $data
     */
    public function save(?DemandEvent $event, array $data): DemandEvent
    {
        $organizationId = $this->tenant->requireOrganization();
        if (array_key_exists('category_ids', $data)) {
            $ids = array_values(array_unique($data['category_ids'] ?? []));
            $known = array_column($this->catalog->categories($organizationId), 'id');
            if (array_diff($ids, $known) !== []) {
                throw ValidationException::withMessages(['category_ids' => ['A selected category does not exist.']]);
            }
            $data['category_ids'] = $ids === [] ? null : $ids;
        }

        $event ??= new DemandEvent(['organization_id' => $organizationId]);
        $creating = ! $event->exists;
        $before = $creating ? [] : $this->snapshot($event);
        $event->fill(array_intersect_key($data, array_flip(self::FIELDS)));

        return DB::transaction(function () use ($event, $creating, $before) {
            $event->save();
            $this->audit->record($creating ? 'demand_event.created' : 'demand_event.updated', $event, old: $before, new: $this->snapshot($event));

            return $event;
        });
    }

    public function delete(DemandEvent $event): void
    {
        DB::transaction(function () use ($event) {
            $before = $this->snapshot($event);
            $event->delete();
            $this->audit->record('demand_event.deleted', $event, old: $before);
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function snapshot(DemandEvent $event): array
    {
        return [
            'name' => $event->name,
            'starts_on' => $event->starts_on->toDateString(),
            'ends_on' => $event->ends_on->toDateString(),
            'uplift_percent' => $event->uplift_percent,
            'category_ids' => $event->category_ids,
            'notes' => $event->notes,
        ];
    }
}
