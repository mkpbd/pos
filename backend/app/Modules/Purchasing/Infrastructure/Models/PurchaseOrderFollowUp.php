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
 * SC5: a note on chasing a late delivery (append-only). Kind `note` (typed by a buyer) or
 * `reminder` (a reminder e-mail went to the supplier).
 *
 * @property string $id
 * @property string $purchase_order_id
 * @property string $kind
 * @property string $note
 * @property ?Carbon $next_follow_up_on
 * @property ?string $created_by
 * @property Carbon $created_at
 */
#[Table('purchase_order_follow_ups', timestamps: false)]
#[Fillable(['organization_id', 'purchase_order_id', 'kind', 'note', 'next_follow_up_on', 'created_by', 'created_at'])]
class PurchaseOrderFollowUp extends Model
{
    use AppendOnly, BelongsToOrganization, HasUuids;

    public const NOTE = 'note';

    public const REMINDER = 'reminder';

    protected function casts(): array
    {
        return ['next_follow_up_on' => 'date', 'created_at' => 'datetime'];
    }
}
