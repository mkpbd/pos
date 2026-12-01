<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * HR2: a salary advance or loan (ADV-000001) recovered by installments from salary runs from
 * start_period on: open → settled (fully recovered), or cancelled (only while nothing is recovered).
 *
 * @property string $id
 * @property string $organization_id
 * @property string $employee_id
 * @property string $branch_id
 * @property string $number
 * @property string $kind
 * @property string $amount
 * @property Carbon $given_on
 * @property string $method
 * @property ?string $reference
 * @property string $installment_amount
 * @property string $start_period
 * @property string $recovered_amount
 * @property string $status
 * @property ?string $reason
 * @property ?string $created_by
 * @property ?Carbon $cancelled_at
 * @property Carbon $created_at
 */
#[Fillable(['organization_id', 'employee_id', 'branch_id', 'number', 'kind', 'amount', 'given_on', 'method', 'reference', 'installment_amount', 'start_period', 'recovered_amount', 'status', 'reason', 'created_by', 'cancelled_by', 'cancelled_at'])]
class EmployeeAdvance extends Model
{
    use BelongsToOrganization, HasUuids;

    public const KINDS = ['advance', 'loan'];

    public const STATUSES = ['open', 'settled', 'cancelled'];

    protected $attributes = ['status' => 'open', 'recovered_amount' => '0'];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'installment_amount' => 'decimal:2',
            'recovered_amount' => 'decimal:2',
            'given_on' => 'date',
            'cancelled_at' => 'datetime',
        ];
    }
}
