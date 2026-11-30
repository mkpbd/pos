<?php

namespace App\Modules\Purchasing\Infrastructure\Models;

use App\Modules\Sales\Infrastructure\Models\AppendOnly;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * SC5: one change of a purchase order's expected delivery date (append-only).
 *
 * @property string $id
 * @property string $purchase_order_id
 * @property ?Carbon $from_date
 * @property Carbon $to_date
 * @property string $reason
 * @property ?string $actor_user_id
 * @property Carbon $created_at
 */
#[Table('purchase_order_expected_date_changes', timestamps: false)]
#[Fillable(['organization_id', 'purchase_order_id', 'from_date', 'to_date', 'reason', 'actor_user_id', 'created_at'])]
class PurchaseOrderExpectedDateChange extends Model
{
    use AppendOnly, BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return ['from_date' => 'date', 'to_date' => 'date', 'created_at' => 'datetime'];
    }
}
