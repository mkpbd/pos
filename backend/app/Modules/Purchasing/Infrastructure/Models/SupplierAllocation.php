<?php

namespace App\Modules\Purchasing\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * SC4a: part of a supplier credit (payment, purchase return, opening advance) applied to one of
 * the supplier's bills (receipt, receipt charge, landed cost voucher, refund, opening balance).
 * Says which documents are settled; never changes the supplier balance. Created or deleted,
 * never updated.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $supplier_id
 * @property string $credit_type payment | purchase_return | opening_balance
 * @property ?string $credit_id null only for opening_balance
 * @property string $debit_type goods_receipt | receipt_charge | landed_cost_voucher | opening_balance | refund
 * @property ?string $debit_id null only for opening_balance
 * @property string $amount
 * @property Carbon $allocated_on
 * @property ?string $created_by
 * @property ?Carbon $created_at
 */
#[Fillable(['organization_id', 'supplier_id', 'credit_type', 'credit_id', 'debit_type', 'debit_id', 'amount', 'allocated_on', 'created_by'])]
class SupplierAllocation extends Model
{
    use BelongsToOrganization, HasUuids;

    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'allocated_on' => 'date',
        ];
    }
}
