<?php

namespace App\Modules\Inventory\Presentation\Http\Controllers;

use App\Modules\Inventory\Application\Actions\PostStockAssembly;
use App\Modules\Inventory\Infrastructure\Models\StockAssembly;
use App\Modules\Inventory\Infrastructure\Models\StockAssemblyLine;
use App\Modules\Inventory\Infrastructure\Models\StockMovement;
use App\Modules\Inventory\Presentation\Http\Support\InventoryPresenter;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * SC9: kit assemblies and break-downs. Costs only with `products.view_cost`.
 */
class AssemblyController
{
    private const QUANTITY = ['regex:/^\d{1,15}(\.\d{1,3})?$/', 'not_regex:/^0+(\.0+)?$/'];

    public function __construct(private readonly InventoryPresenter $presenter) {}

    /**
     * Kit assemblies
     *
     * Filters: `branch_id`, `store_id`, `kind` (assemble | disassemble), `variant_id` (the kit or
     * a component), `from` / `to` (posting date), `search` (number).
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'branch_id' => ['sometimes', 'uuid'],
            'store_id' => ['sometimes', 'uuid'],
            'kind' => ['sometimes', Rule::in(StockAssembly::KINDS)],
            'variant_id' => ['sometimes', 'uuid'],
            'from' => ['sometimes', 'date_format:Y-m-d'],
            'to' => ['sometimes', 'date_format:Y-m-d'],
        ]);
        /** @var TenantUser $user */
        $user = $request->user();

        $query = StockAssembly::query()->withCount('lines')
            ->when($request->query('store_id'), fn (Builder $q, string $id) => $q->where('store_id', $id))
            ->when($request->query('kind'), fn (Builder $q, string $kind) => $q->where('kind', $kind))
            ->when($request->query('variant_id'), fn (Builder $q, string $id) => $q->where(fn (Builder $w) => $w
                ->where('kit_variant_id', $id)
                ->orWhereHas('lines', fn (Builder $l) => $l->where('component_variant_id', $id))))
            ->when($request->query('from'), fn (Builder $q, string $from) => $q->whereDate('posted_at', '>=', $from))
            ->when($request->query('to'), fn (Builder $q, string $to) => $q->whereDate('posted_at', '<=', $to));
        $this->presenter->scopeBranches($query, $user, $request->query('branch_id'));

        ListQuery::apply($query, $request, sortable: ['created_at', 'number'], searchable: ['number']);
        $page = $query->paginate(ListQuery::perPage($request));
        $items = collect($page->items());
        $lookups = $this->presenter->lookups($items->pluck('kit_variant_id')->all(), $items->pluck('store_id')->all(), $items->pluck('kit_batch_id')->all());
        $withCost = $user->can('products.view_cost');

        return ApiResponse::paginated($page, fn (StockAssembly $a) => new JsonResource($this->header($a, $lookups, $withCost) + ['lines_count' => $a->lines_count]));
    }

    /**
     * Preview an assembly
     *
     * What `quantity` kits need (assemble) or give back (disassemble) in the store: per component
     * needed, on hand (usable stock), short and estimated cost; `kit` (the kit's on hand and
     * short), `max_buildable`, `estimated_kit_unit_cost`, `estimated_total_cost`, `can_post`.
     * Costs are null without `products.view_cost`.
     */
    public function preview(Request $request, PostStockAssembly $assemblies): JsonResponse
    {
        $data = $request->validate([
            'store_id' => ['required', 'uuid'],
            'kit_variant_id' => ['required', 'uuid'],
            'quantity' => ['sometimes', ...self::QUANTITY],
            'kind' => ['sometimes', Rule::in(StockAssembly::KINDS)],
        ]);
        /** @var TenantUser $user */
        $user = $request->user();
        $preview = $assemblies->preview($user, $data['store_id'], $data['kit_variant_id'], $data['quantity'] ?? '1', $data['kind'] ?? 'assemble');
        if (! $user->can('products.view_cost')) {
            $preview['estimated_total_cost'] = null;
            $preview['estimated_kit_unit_cost'] = null;
            $preview['components'] = array_map(fn (array $r) => ['estimated_cost' => null] + $r, $preview['components']);
        }

        return ApiResponse::success($preview);
    }

    /**
     * Post an assembly
     *
     * `kind` assemble: the kit's current components leave the store (first expiry first, recalled
     * and expired batches skipped) and `quantity` kits come in at their value. disassemble: kits
     * leave at their average cost and the components come back. Never below zero, whatever the
     * store allows: 422 INSUFFICIENT_STOCK with `details.short: [{variant_id, needed, available}]`.
     * Also 422 KIT_NO_COMPONENTS, KIT_INVALID_PRODUCT, DISASSEMBLY_BATCH_TRACKED.
     */
    public function store(Request $request, PostStockAssembly $post): JsonResponse
    {
        $data = $request->validate([
            'store_id' => ['required', 'uuid'],
            'kind' => ['required', Rule::in(StockAssembly::KINDS)],
            'kit_variant_id' => ['required', 'uuid'],
            'quantity' => ['required', ...self::QUANTITY],
            'notes' => ['nullable', 'string', 'max:1000'],
        ], ['quantity.regex' => 'Enter a quantity above zero with up to 3 decimals.', 'quantity.not_regex' => 'Enter a quantity above zero with up to 3 decimals.']);
        /** @var TenantUser $user */
        $user = $request->user();

        return ApiResponse::created($this->present($post($user, $data), $user->can('products.view_cost')));
    }

    public function show(Request $request, StockAssembly $assembly): JsonResponse
    {
        /** @var TenantUser $user */
        $user = $request->user();
        if (! $user->canAccessBranch($assembly->branch_id)) {
            throw new NotFoundHttpException;
        }

        return ApiResponse::success($this->present($assembly, $user->can('products.view_cost')));
    }

    /**
     * @param  array{variants: array<string, array<string, mixed>>, stores: array<string, array<string, mixed>>, batches: array<string, array<string, mixed>>}  $lookups
     * @return array<string, mixed>
     */
    private function header(StockAssembly $a, array $lookups, bool $withCost): array
    {
        return [
            'id' => $a->id,
            'number' => $a->number,
            'kind' => $a->kind,
            'store' => $lookups['stores'][$a->store_id] ?? null,
            'kit_variant' => InventoryPresenter::variant($lookups['variants'][$a->kit_variant_id] ?? null),
            'quantity' => $a->quantity,
            'kit_batch' => $a->kit_batch_id ? ($lookups['batches'][$a->kit_batch_id] ?? null) : null,
            'kit_unit_cost' => $withCost ? $a->kit_unit_cost : null,
            'total_cost' => $withCost ? $a->total_cost : null,
            'notes' => $a->notes,
            'created_by' => $a->created_by,
            'posted_at' => $a->posted_at->toIso8601String(),
            'created_at' => $a->created_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function present(StockAssembly $assembly, bool $withCost): array
    {
        /** @var Collection<int, StockAssemblyLine> $lines */
        $lines = $assembly->lines()->get();
        // The kit's own movements: which kit batches it made (assemble) or used (disassemble).
        $kitMoves = StockMovement::query()
            ->where('reference_type', 'stock_assembly')->where('reference_id', $assembly->id)
            ->where('variant_id', $assembly->kit_variant_id)
            ->orderBy('created_at')->orderBy('id')
            ->get(['batch_id', 'quantity', 'unit_cost']);
        $batchIds = [$assembly->kit_batch_id, ...$kitMoves->pluck('batch_id')->all()];
        foreach ($lines as $line) {
            $batchIds = [...$batchIds, ...array_column($line->allocations ?? [], 'batch_id')];
        }
        $lookups = $this->presenter->lookups([$assembly->kit_variant_id, ...$lines->pluck('component_variant_id')->all()], [$assembly->store_id], array_values(array_filter($batchIds)));
        $allocation = fn (?string $batchId, string $quantity, string $unitCost) => [
            'batch_id' => $batchId,
            'batch_number' => $batchId ? ($lookups['batches'][$batchId]['batch_number'] ?? null) : null,
            'expires_on' => $batchId ? ($lookups['batches'][$batchId]['expires_on'] ?? null) : null,
            'quantity' => $quantity,
            'unit_cost' => $withCost ? $unitCost : null,
        ];

        return $this->header($assembly, $lookups, $withCost) + [
            'kit_allocations' => $kitMoves->map(fn (StockMovement $m) => $allocation($m->batch_id, ltrim((string) $m->quantity, '-'), (string) $m->unit_cost))->values(),
            'lines' => $lines->map(fn (StockAssemblyLine $l) => [
                'id' => $l->id,
                'component_variant' => InventoryPresenter::variant($lookups['variants'][$l->component_variant_id] ?? null),
                'quantity' => $l->quantity,
                'unit_cost' => $withCost ? $l->unit_cost : null,
                'total_cost' => $withCost ? $l->total_cost : null,
                'allocations' => array_map(fn (array $a) => $allocation($a['batch_id'], (string) $a['quantity'], (string) $a['unit_cost']), $l->allocations ?? []),
            ])->values(),
        ];
    }
}
