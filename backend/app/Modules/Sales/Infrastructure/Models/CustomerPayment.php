<?php

namespace App\Modules\Sales\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use LogicException;

/**
 * Money a customer paid against their account (dues of credit sales). Append-only, except that
 * it can be voided once (CT2). A voided payment counts nowhere: sum `notVoided()` rows.
 *
 * @property string $id
 * @property string $branch_id
 * @property string $customer_id
 * @property string $number
 * @property string $currency
 * @property string $amount
 * @property ?string $balance_before CT2: what the customer owed just before this payment (null: made before CT2)
 * @property string $method
 * @property ?string $wallet
 * @property ?string $reference
 * @property ?string $notes
 * @property ?string $created_by
 * @property Carbon $created_at
 * @property ?Carbon $voided_at
 * @property ?string $voided_by
 * @property ?string $void_reason
 */
#[Table(timestamps: false)]
#[Fillable(['organization_id', 'branch_id', 'customer_id', 'number', 'currency', 'amount', 'balance_before', 'method', 'wallet', 'reference', 'notes', 'created_by', 'created_at', 'voided_at', 'voided_by', 'void_reason'])]
class CustomerPayment extends Model
{
    use BelongsToOrganization, HasUuids;

    private const VOID_COLUMNS = ['voided_at', 'voided_by', 'void_reason'];

    /** Mirrors the PostgreSQL trigger prevent_customer_payment_mutation(). */
    protected static function booted(): void
    {
        static::updating(function (self $payment) {
            if ($payment->getOriginal('voided_at') !== null || array_diff(array_keys($payment->getDirty()), self::VOID_COLUMNS) !== []) {
                throw new LogicException('CustomerPayment rows are append-only.');
            }
        });
        static::deleting(fn () => throw new LogicException('CustomerPayment rows are append-only.'));
    }

    /**
     * @param  Builder<self>  $query
     */
    public function scopeNotVoided(Builder $query): void
    {
        $query->whereNull('customer_payments.voided_at');
    }

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'balance_before' => 'decimal:2',
            'created_at' => 'datetime',
            'voided_at' => 'datetime',
        ];
    }
}
