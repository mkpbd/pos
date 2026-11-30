<?php

namespace App\Modules\Inventory\Presentation\Http\Controllers;

use App\Modules\Inventory\Application\Actions\DecideWriteOff;
use App\Modules\Inventory\Application\Actions\PostStockAdjustment;
use App\Modules\Inventory\Domain\AdjustmentReason;
use App\Modules\Inventory\Domain\AdjustmentStatus;
use App\Modules\Inventory\Infrastructure\Models\StockAdjustment;
use App\Modules\Inventory\Infrastructure\Models\StockAdjustmentLine;
use App\Modules\Inventory\Presentation\Http\Exports\AdjustmentsExport;
use App\Modules\Inventory\Presentation\Http\Requests\PostAdjustmentRequest;
use App\Modules\Inventory\Presentation\Http\Support\InventoryPresenter;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class AdjustmentController
{
    public function __construct(private readonly InventoryPresenter $presenter) {}

    /**
     * Stock adjustments
     *
     * Filters: `branch_id`, `reason`, SC6 `status` (posted | pending_approval | rejected). SC6:
     * `meta.pending_count` = write-offs waiting for approval in the user's branches.
     */
    public function index(Request $request, ListExporter $exports): Response
    {
        $request->validate([
            'branch_id' => ['sometimes', 'uuid'],
            'reason' => ['sometimes', Rule::enum(AdjustmentReason::class)],
            'status' => ['sometimes', Rule::enum(AdjustmentStatus::class)],
        ]);
        /** @var TenantUser $user */
        $user = $request->user();

        $query = StockAdjustment::query()->withCount('lines')
            ->when($request->query('reason'), fn (Builder $q, string $reason) => $q->where('reason', $reason))
            ->when($request->query('status'), fn (Builder $q, string $status) => $q->where('status', $status));
        $this->presenter->scopeBranches($query, $user, $request->query('branch_id'));

        ListQuery::apply($query, $request, sortable: ['created_at', 'number'], searchable: ['number']);
        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, AdjustmentsExport::class, RowSource::fromQuery($query, fn (Collection $adjustments) => $adjustments->map($this->rows($adjustments))));
        }
        $page = $query->paginate(ListQuery::perPage($request));

        $row = $this->rows(collect($page->items()));

        $pending = StockAdjustment::query()->where('status', AdjustmentStatus::PendingApproval->value);
        $this->presenter->scopeBranches($pending, $user, null);

        return ApiResponse::paginated($page, fn (StockAdjustment $a) => new JsonResource($row($a)), ['pending_count' => $pending->count()]);
    }

    /**
     * @param  Collection<int, StockAdjustment>  $adjustments
     * @return callable(StockAdjustment): array<string, mixed>
     */
    private function rows(Collection $adjustments): callable
    {
        $stores = $this->presenter->lookups(storeIds: $adjustments->pluck('store_id')->all())['stores'];

        return fn (StockAdjustment $a) => [
            'id' => $a->id,
            'number' => $a->number,
            'reason' => $a->reason,
            'status' => $a->status->value,
            'store' => $stores[$a->store_id] ?? null,
            'lines_count' => $a->lines_count,
            'note' => $a->note,
            'created_by' => $a->created_by,
            'created_at' => $a->created_at?->toIso8601String(),
        ];
    }

    public function show(Request $request, StockAdjustment $adjustment): JsonResponse
    {
        /** @var TenantUser $user */
        $user = $request->user();
        if (! $user->canAccessBranch($adjustment->branch_id)) {
            throw new NotFoundHttpException;
        }

        return ApiResponse::success($this->present($adjustment, $user->can('products.view_cost')));
    }

    /**
     * Post a stock adjustment
     *
     * Lines carry a signed `quantity`. Q1: with reason `count` a line may give `counted_quantity`
     * (≥ 0) instead — the server locks the stock level, posts `counted − on hand` and keeps both
     * (`counted_quantity`, `system_quantity` on the line); batch-tracked products are counted per
     * batch (`batch_id`, or `batch_number` for a batch not recorded yet). Lines matching the stock
     * are skipped; all matching → 422 NOTHING_TO_ADJUST.
     */
    public function store(PostAdjustmentRequest $request, PostStockAdjustment $post): JsonResponse
    {
        /** @var TenantUser $user */
        $user = $request->user();

        return ApiResponse::created($this->present($post($user, $request->validated()), $request->user()->can('products.view_cost')));
    }

    /**
     * Approve a write-off
     *
     * SC6: posts a write-off waiting for approval (stock re-checked). Not by the person who
     * entered it (422 SELF_APPROVAL); 422 ADJUSTMENT_NOT_PENDING once rejected. Repeating returns it.
     */
    public function approve(Request $request, StockAdjustment $adjustment, DecideWriteOff $decide): JsonResponse
    {
        /** @var TenantUser $user */
        $user = $request->user();

        return ApiResponse::success($this->present($decide->approve($user, $adjustment), $user->can('products.view_cost')));
    }

    /**
     * Reject a write-off
     *
     * SC6: nothing is posted; the reason is kept. 422 ADJUSTMENT_NOT_PENDING once approved.
     */
    public function reject(Request $request, StockAdjustment $adjustment, DecideWriteOff $decide): JsonResponse
    {
        $data = $request->validate(['reason' => ['required', 'string', 'max:500']]);
        /** @var TenantUser $user */
        $user = $request->user();

        return ApiResponse::success($this->present($decide->reject($user, $adjustment, $data['reason']), $user->can('products.view_cost')));
    }

    /**
     * @return array<string, mixed>
     */
    private function present(StockAdjustment $adjustment, bool $withCost): array
    {
        $lines = $adjustment->lines()->get();
        $lookups = $this->presenter->lookups($lines->pluck('variant_id')->all(), [$adjustment->store_id], $lines->pluck('batch_id')->all());

        return [
            'id' => $adjustment->id,
            'number' => $adjustment->number,
            'reason' => $adjustment->reason,
            // SC6: posted | pending_approval | rejected, and who decided.
            'status' => $adjustment->status->value,
            'value' => $withCost ? $lines->reduce(fn (string $sum, StockAdjustmentLine $l) => Decimal::add($sum, Decimal::mul(ltrim((string) $l->quantity, '-'), (string) $l->unit_cost, 2), 2), '0.00') : null,
            'approved_by' => $adjustment->approved_by,
            'approved_at' => $adjustment->approved_at?->toIso8601String(),
            'rejected_by' => $adjustment->rejected_by,
            'rejected_at' => $adjustment->rejected_at?->toIso8601String(),
            'rejection_reason' => $adjustment->rejection_reason,
            'note' => $adjustment->note,
            'store' => $lookups['stores'][$adjustment->store_id] ?? null,
            'created_by' => $adjustment->created_by,
            'created_at' => $adjustment->created_at?->toIso8601String(),
            'lines' => $lines->map(fn (StockAdjustmentLine $l) => [
                'id' => $l->id,
                'variant' => InventoryPresenter::variant($lookups['variants'][$l->variant_id] ?? null),
                'batch' => $l->batch_id ? ($lookups['batches'][$l->batch_id] ?? null) : null,
                'quantity' => $l->quantity,
                'unit_cost' => $withCost ? $l->unit_cost : null,
                // Q1: stock count lines — what was counted and what the system held (null otherwise).
                'counted_quantity' => $l->counted_quantity,
                'system_quantity' => $l->system_quantity,
            ])->values(),
        ];
    }
}
