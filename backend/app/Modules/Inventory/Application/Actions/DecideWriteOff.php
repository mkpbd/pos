<?php

namespace App\Modules\Inventory\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Inventory\Application\Contracts\SerialRegister;
use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Application\Services\StoreAccess;
use App\Modules\Inventory\Domain\AdjustmentStatus;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\SerialStatus;
use App\Modules\Inventory\Domain\StockChange;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\Inventory\Infrastructure\Models\StockAdjustment;
use App\Modules\Inventory\Infrastructure\Models\StockAdjustmentLine;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * SC6: approves or rejects a write-off waiting for approval (PostStockAdjustment). Approving
 * posts it exactly as a write-off under the limit would have been posted — serials written off,
 * stock out at the current average cost (the ledger re-checks the stock under its row locks),
 * the lines' cost updated to what was posted, the journal queued — in one transaction with the
 * adjustment row locked. The person who entered it cannot approve it (SELF_APPROVAL). Repeating
 * a decision already taken returns the adjustment unchanged.
 */
class DecideWriteOff
{
    public function __construct(
        private readonly StoreAccess $storeAccess,
        private readonly StockLedger $ledger,
        private readonly SerialRegister $serialRegister,
        private readonly AuditTrail $audit,
        private readonly JournalPoster $journals,
    ) {}

    /**
     * @throws BusinessRuleViolation SELF_APPROVAL, ADJUSTMENT_NOT_PENDING, INSUFFICIENT_STOCK, SERIAL_NOT_IN_STOCK
     */
    public function approve(TenantUser $actor, StockAdjustment $adjustment): StockAdjustment
    {
        return DB::transaction(function () use ($actor, $adjustment) {
            $locked = $this->lock($actor, $adjustment);
            if ($locked->status === AdjustmentStatus::Posted) {
                return $locked;
            }
            $this->expectPending($locked);
            if ($locked->created_by !== null && $locked->created_by === (string) $actor->getAuthIdentifier()) {
                throw new BusinessRuleViolation('SELF_APPROVAL', 'You cannot approve a write-off you entered yourself.');
            }
            $store = $this->storeAccess->require($actor, $locked->store_id);

            /** @var list<StockAdjustmentLine> $lines */
            $lines = $locked->lines()->orderBy('id')->get()->all();
            $reference = new StockReference('stock_adjustment', $locked->id, $locked->number);
            foreach ($lines as $line) {
                if (($line->serials ?? []) !== []) {
                    $this->serialRegister->issue($store['id'], $line->variant_id, $line->serials, SerialStatus::WrittenOff, $reference);
                }
            }
            $posted = $this->ledger->post(array_map(fn (StockAdjustmentLine $l) => new StockChange(
                storeId: $store['id'],
                variantId: $l->variant_id,
                batchId: $l->batch_id,
                type: MovementType::AdjustmentOut,
                quantity: Decimal::negate((string) $l->quantity, 3),
                unitCost: null,
            ), $lines), $reference);
            foreach ($lines as $i => $line) {
                $line->forceFill(['unit_cost' => $posted[$i]['unit_cost'] ?? '0'])->save();
            }

            $locked->forceFill([
                'status' => AdjustmentStatus::Posted,
                'approved_by' => (string) $actor->getAuthIdentifier(),
                'approved_at' => now(),
            ])->save();
            $this->audit->record('stock_adjustment.approved', $locked, ['status' => AdjustmentStatus::PendingApproval->value], [
                'status' => AdjustmentStatus::Posted->value,
                'number' => $locked->number,
                'reason' => $locked->reason,
                'lines' => count($lines),
            ]);
            $this->journals->queue('stock_adjustment', $locked->id);

            return $locked;
        });
    }

    /**
     * @throws BusinessRuleViolation ADJUSTMENT_NOT_PENDING
     */
    public function reject(TenantUser $actor, StockAdjustment $adjustment, string $reason): StockAdjustment
    {
        return DB::transaction(function () use ($actor, $adjustment, $reason) {
            $locked = $this->lock($actor, $adjustment);
            if ($locked->status === AdjustmentStatus::Rejected) {
                return $locked;
            }
            $this->expectPending($locked);

            $reason = trim($reason);
            $locked->forceFill([
                'status' => AdjustmentStatus::Rejected,
                'rejected_by' => (string) $actor->getAuthIdentifier(),
                'rejected_at' => now(),
                'rejection_reason' => $reason,
            ])->save();
            $this->audit->record('stock_adjustment.rejected', $locked, ['status' => AdjustmentStatus::PendingApproval->value], [
                'status' => AdjustmentStatus::Rejected->value,
                'number' => $locked->number,
                'reason' => $reason,
            ]);

            return $locked;
        });
    }

    private function lock(TenantUser $actor, StockAdjustment $adjustment): StockAdjustment
    {
        if (! $actor->canAccessBranch($adjustment->branch_id)) {
            throw new NotFoundHttpException;
        }

        return StockAdjustment::query()->whereKey($adjustment->id)->lockForUpdate()->firstOrFail();
    }

    private function expectPending(StockAdjustment $adjustment): void
    {
        if ($adjustment->status !== AdjustmentStatus::PendingApproval) {
            throw new BusinessRuleViolation('ADJUSTMENT_NOT_PENDING', "Stock adjustment {$adjustment->number} is {$adjustment->status->value}; only a write-off waiting for approval can be approved or rejected.");
        }
    }
}
