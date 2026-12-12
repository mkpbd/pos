<?php

namespace App\Modules\Layaways\Infrastructure\Models;

use App\Modules\Layaways\Domain\LayawayStatus;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * LAY1: a layaway — goods set aside for a customer at the prices of the day, against deposits,
 * to be paid off and picked up by `due_date` (the pickup makes the sale `completed_sale_id`)
 * or cancelled (deposits refunded less `forfeit_total`).
 *
 * @property string $id
 * @property string $organization_id
 * @property string $branch_id
 * @property string $store_id
 * @property string $number
 * @property LayawayStatus $status
 * @property string $customer_id
 * @property string $currency
 * @property string $tax_mode
 * @property string $subtotal
 * @property string $item_discount_total
 * @property string $invoice_discount_total
 * @property string $tax_total
 * @property string $total
 * @property string $deposit_total
 * @property string $refund_total
 * @property string $forfeit_total
 * @property CarbonImmutable $due_date
 * @property ?string $notes
 * @property ?string $created_by
 * @property ?string $completed_sale_id
 * @property ?CarbonImmutable $completed_at
 * @property ?CarbonImmutable $cancelled_at
 * @property ?string $cancelled_by
 * @property ?string $cancellation_reason
 */
#[Fillable([
    'id', 'organization_id', 'branch_id', 'store_id', 'number', 'status', 'customer_id', 'currency', 'tax_mode',
    'subtotal', 'item_discount_total', 'invoice_discount_total', 'tax_total', 'total', 'deposit_total', 'refund_total', 'forfeit_total',
    'due_date', 'notes', 'created_by', 'completed_sale_id', 'completed_at', 'cancelled_at', 'cancelled_by', 'cancellation_reason',
])]
class Layaway extends Model
{
    use BelongsToOrganization, HasUuids;

    protected $table = 'layaways';

    protected function casts(): array
    {
        return [
            'status' => LayawayStatus::class,
            'subtotal' => 'decimal:2',
            'item_discount_total' => 'decimal:2',
            'invoice_discount_total' => 'decimal:2',
            'tax_total' => 'decimal:2',
            'total' => 'decimal:2',
            'deposit_total' => 'decimal:2',
            'refund_total' => 'decimal:2',
            'forfeit_total' => 'decimal:2',
            'due_date' => 'immutable_date',
            'completed_at' => 'immutable_datetime',
            'cancelled_at' => 'immutable_datetime',
        ];
    }

    public function lines(): HasMany
    {
        return $this->hasMany(LayawayLine::class)->orderBy('position');
    }

    public function payments(): HasMany
    {
        return $this->hasMany(LayawayPayment::class)->orderBy('created_at');
    }
}
