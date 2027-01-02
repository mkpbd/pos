<?php

namespace App\Modules\Sales\Infrastructure\Models;

use App\Modules\Sales\Domain\SaleStatus;
use App\Modules\Sales\Domain\TaxMode;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use LogicException;

/**
 * A posted sale invoice. Immutable once written; cancelling it is the only change allowed.
 *
 * @property string $id
 * @property string $branch_id
 * @property string $store_id
 * @property string $number
 * @property ?string $customer_id
 * @property SaleStatus $status
 * @property TaxMode $tax_mode
 * @property string $currency
 * @property string $subtotal
 * @property string $item_discount_total
 * @property ?string $invoice_discount_type
 * @property ?string $invoice_discount_value
 * @property ?string $invoice_discount_source
 * @property string $invoice_discount_total
 * @property string $tax_total
 * @property string $total
 * @property string $paid_total
 * @property string $change_total
 * @property string $due_total
 * @property string $cost_total
 * @property ?string $notes
 * @property Carbon $sold_at
 * @property ?string $created_by
 * @property int $receipt_prints
 * @property ?Carbon $cancelled_at
 * @property ?string $cancelled_by
 * @property ?string $cancellation_reason
 * @property Carbon $created_at
 * @property ?string $coupon_code POS1a: the coupon applied
 * @property ?string $discount_approved_by POS1a: the manager who approved the manual discounts
 * @property ?string $balance_before CT2: what the customer owed just before this sale (null: walk-in, or sold before CT2)
 * @property ?CarbonImmutable $due_date CT1: the day a credit sale must be paid by
 * @property ?string $credit_approved_by CT1: who let the sale pass the customer's credit terms
 */
#[Fillable([
    'id', 'organization_id', 'branch_id', 'store_id', 'number', 'customer_id', 'sold_by_user_id', 'status', 'tax_mode', 'currency',
    'subtotal', 'item_discount_total', 'invoice_discount_type', 'invoice_discount_value', 'invoice_discount_source',
    'invoice_discount_total', 'tax_total', 'total', 'rounding_total', 'paid_total', 'change_total', 'due_total', 'cost_total',
    'notes', 'sold_at', 'created_by', 'cancelled_at', 'cancelled_by', 'cancellation_reason',
    'coupon_code', 'discount_approved_by', 'balance_before', 'due_date', 'credit_approved_by',
])]
class Sale extends Model
{
    use BelongsToOrganization, HasUuids;

    /** Columns a posted sale may still change: its cancellation. */
    private const MUTABLE = ['status', 'cancelled_at', 'cancelled_by', 'cancellation_reason', 'updated_at'];

    protected function casts(): array
    {
        return [
            'status' => SaleStatus::class,
            'tax_mode' => TaxMode::class,
            'subtotal' => 'decimal:2',
            'item_discount_total' => 'decimal:2',
            'invoice_discount_value' => 'decimal:2',
            'invoice_discount_total' => 'decimal:2',
            'tax_total' => 'decimal:2',
            'total' => 'decimal:2',
            'rounding_total' => 'decimal:2',
            'receipt_prints' => 'integer',
            'paid_total' => 'decimal:2',
            'change_total' => 'decimal:2',
            'due_total' => 'decimal:2',
            'balance_before' => 'decimal:2',
            'due_date' => 'immutable_date',
            'cost_total' => 'decimal:2',
            'sold_at' => 'datetime',
            'cancelled_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::updating(function (Sale $sale) {
            if (array_diff(array_keys($sale->getDirty()), self::MUTABLE) !== []) {
                throw new LogicException('Posted sales are immutable; only their cancellation can be recorded.');
            }
        });
        static::deleting(fn () => throw new LogicException('Posted sales cannot be deleted.'));
    }

    /**
     * @return HasMany<SaleLine, $this>
     */
    public function lines(): HasMany
    {
        return $this->hasMany(SaleLine::class)->orderBy('position');
    }

    /**
     * @return HasMany<SalePayment, $this>
     */
    public function payments(): HasMany
    {
        return $this->hasMany(SalePayment::class)->orderBy('created_at');
    }

    /**
     * POS1a: the promotions the sale used.
     *
     * @return HasMany<SalePromotion, $this>
     */
    public function promotions(): HasMany
    {
        return $this->hasMany(SalePromotion::class)->orderBy('id');
    }
}
