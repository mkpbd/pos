<?php

namespace App\Modules\Inventory\Infrastructure\Queries;

use App\Modules\Inventory\Application\Contracts\PendingWriteOffs;
use App\Modules\Inventory\Domain\AdjustmentStatus;
use App\Modules\Inventory\Infrastructure\Models\StockAdjustment;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;

/**
 * SC6: the pending write-offs read model (own tables only).
 */
class EloquentPendingWriteOffs implements PendingWriteOffs
{
    public function forApprover(TenantUser $user, ?string $search = null, ?CarbonInterface $submittedBefore = null): array
    {
        $me = (string) $user->getAuthIdentifier();
        $branches = $user->accessibleBranchIds();
        $search = trim((string) $search);

        return StockAdjustment::query()
            ->where('status', AdjustmentStatus::PendingApproval->value)
            ->where(fn (Builder $q) => $q->whereNull('created_by')->orWhere('created_by', '!=', $me))
            ->when($branches !== null, fn (Builder $q) => $q->whereIn('branch_id', $branches))
            ->when($search !== '', fn (Builder $q) => $q->whereLike('number', '%'.addcslashes($search, '%_\\').'%'))
            ->when($submittedBefore !== null, fn (Builder $q) => $q->where('created_at', '<', $submittedBefore))
            ->select('stock_adjustments.*')
            ->selectRaw('(SELECT COALESCE(SUM(ROUND(ABS(l.quantity) * l.unit_cost, 2)), 0) FROM stock_adjustment_lines l WHERE l.stock_adjustment_id = stock_adjustments.id) AS write_off_value')
            ->withCount('lines')
            ->orderBy('created_at')->orderBy('number')
            ->get()
            ->map(fn (StockAdjustment $a) => [
                'id' => $a->id,
                'number' => $a->number,
                'reason' => $a->reason,
                'value' => Decimal::round((string) ($a->getAttribute('write_off_value') ?? '0'), 2),
                'branch_id' => $a->branch_id,
                'store_id' => $a->store_id,
                'created_by' => $a->created_by,
                'created_at' => (string) $a->created_at?->toIso8601String(),
                'line_count' => (int) $a->getAttribute('lines_count'),
            ])
            ->values()
            ->all();
    }
}
