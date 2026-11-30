<?php

namespace App\Modules\Purchasing\Presentation\Http\Controllers;

use App\Modules\Catalog\Application\Contracts\CatalogDirectory;
use App\Modules\Purchasing\Application\Actions\ManageDemandEvents;
use App\Modules\Purchasing\Infrastructure\Models\DemandEvent;
use App\Modules\Purchasing\Presentation\Http\Requests\SaveDemandEventRequest;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;

/**
 * Demand events (SC8): festival / season dates that lift the reorder forecast.
 */
class DemandEventController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly CatalogDirectory $catalog,
    ) {}

    /**
     * List demand events
     *
     * Newest first (by start date). `meta.presets` lists the names the UI offers.
     */
    public function index(Request $request): JsonResponse
    {
        $page = DemandEvent::query()->orderByDesc('starts_on')->orderBy('name')->orderBy('id')->paginate(ListQuery::perPage($request));
        $present = $this->presenter(collect($page->items()));

        return ApiResponse::paginated($page, fn (DemandEvent $event) => new JsonResource($present($event)), ['presets' => DemandEvent::PRESETS]);
    }

    public function show(DemandEvent $demandEvent): JsonResponse
    {
        return ApiResponse::success($this->presenter(collect([$demandEvent]))($demandEvent));
    }

    public function store(SaveDemandEventRequest $request, ManageDemandEvents $events): JsonResponse
    {
        $event = $events->save(null, $this->data($request));

        return ApiResponse::created($this->presenter(collect([$event]))($event));
    }

    public function update(SaveDemandEventRequest $request, DemandEvent $demandEvent, ManageDemandEvents $events): JsonResponse
    {
        $event = $events->save($demandEvent, $this->data($request));

        return ApiResponse::success($this->presenter(collect([$event]))($event));
    }

    public function destroy(DemandEvent $demandEvent, ManageDemandEvents $events): JsonResponse
    {
        $events->delete($demandEvent);

        return ApiResponse::noContent();
    }

    /**
     * A full replacement: omitted optional fields are cleared.
     *
     * @return array<string, mixed>
     */
    private function data(SaveDemandEventRequest $request): array
    {
        return $request->validated() + ['category_ids' => null, 'notes' => null];
    }

    /**
     * @param  Collection<int, DemandEvent>  $events
     * @return callable(DemandEvent): array<string, mixed>
     */
    private function presenter(Collection $events): callable
    {
        $ids = $events->flatMap(fn (DemandEvent $e) => $e->category_ids ?? [])->unique()->values()->all();
        $categories = $ids === [] ? [] : $this->catalog->describe($this->tenant->requireOrganization(), ['categories' => $ids])['categories'];

        return fn (DemandEvent $e) => [
            'id' => $e->id,
            'name' => $e->name,
            'starts_on' => $e->starts_on->toDateString(),
            'ends_on' => $e->ends_on->toDateString(),
            'uplift_percent' => $e->uplift_percent,
            'category_ids' => $e->category_ids,
            'categories' => $e->category_ids === null ? null
                : array_values(array_map(fn (string $id) => $categories[$id] ?? ['id' => $id, 'name' => null], $e->category_ids)),
            'notes' => $e->notes,
            'created_at' => $e->created_at?->toIso8601String(),
            'updated_at' => $e->updated_at?->toIso8601String(),
        ];
    }
}
