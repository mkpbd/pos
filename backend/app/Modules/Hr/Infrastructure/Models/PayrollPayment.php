<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * HR2: salary paid on a payroll line (posted as payroll_payment).
 *
 * @property string $id
 * @property string $payroll_run_id
 * @property string $payroll_line_id
 * @property string $employee_id
 * @property string $amount
 * @property string $method
 * @property Carbon $paid_on
 * @property ?string $reference
 * @property ?string $created_by
 * @property Carbon $created_at
 */
#[Fillable(['organization_id', 'payroll_run_id', 'payroll_line_id', 'employee_id', 'amount', 'method', 'paid_on', 'reference', 'created_by'])]
class PayrollPayment extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return ['amount' => 'decimal:2', 'paid_on' => 'date'];
    }
}
