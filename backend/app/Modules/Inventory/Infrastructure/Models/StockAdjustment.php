<?php

namespace App\Modules\Inventory\Infrastructure\Models;

use App\Modules\Inventory\Domain\AdjustmentStatus;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * Stock adjustment (opening stock, count differences, damage, …). Immutable once posted. SC6: a
 * write-off above the approval limit is saved `pending_approval` (no stock moved, no journal)
 * until a manager approves (posted) or rejects it.
 *
 * @property string $id
 * @property string $branch_id
 * @property string $store_id
 * @property string $number
 * @property string $reason
 * @property ?string $note
 * @property ?string $created_by
 * @property AdjustmentStatus $status
 * @property ?string $approved_by
 * @property ?Carbon $approved_at
 * @property ?string $rejected_by
 * @property ?Carbon $rejected_at
 * @property ?string $rejection_reason
 */
#[Fillable(['organization_id', 'branch_id', 'store_id', 'number', 'reason', 'note', 'created_by', 'status'])]
class StockAdjustment extends Model
{
    use BelongsToOrganization, HasUuids;

    protected $attributes = ['status' => 'posted'];

    protected function casts(): array
    {
        return [
            'status' => AdjustmentStatus::class,
            'approved_at' => 'datetime',
            'rejected_at' => 'datetime',
        ];
    }

    /**
     * @return HasMany<StockAdjustmentLine, $this>
     */
    public function lines(): HasMany
    {
        return $this->hasMany(StockAdjustmentLine::class);
    }
}
