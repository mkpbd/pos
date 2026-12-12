<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * HR2: one employee's line of a payroll run, with snapshots of the employee and the salary
 * structure, the attendance figures, earnings, deductions and totals (see PayrollCalculator).
 *
 * @property string $id
 * @property string $organization_id
 * @property string $payroll_run_id
 * @property string $employee_id
 * @property string $employee_code
 * @property string $employee_name
 * @property ?string $designation
 * @property string $payment_method
 * @property ?string $bank_name
 * @property ?string $account_masked
 * @property ?string $salary_structure_id
 * @property string $basic
 * @property string $house_rent
 * @property string $medical
 * @property string $conveyance
 * @property string $other_allowance
 * @property string $structure_gross
 * @property string $tds_monthly
 * @property bool $pf_enabled
 * @property int $days_in_month
 * @property int $employment_days
 * @property string $unpaid_days
 * @property array<string, mixed> $unpaid_breakdown
 * @property array<string, mixed> $attendance
 * @property string $overtime_hours
 * @property string $prorated_gross
 * @property string $absence_deduction
 * @property string $overtime_pay
 * @property string $bonus
 * @property string $additions
 * @property ?string $additions_note
 * @property string $tds
 * @property bool $tds_manual
 * @property string $pf_employee
 * @property string $pf_employer
 * @property string $advance_recovery
 * @property bool $advance_recovery_manual
 * @property string $other_deductions
 * @property ?string $other_deductions_note
 * @property string $gross_earned
 * @property string $total_deductions
 * @property string $rounding
 * @property string $net_pay
 * @property string $paid_amount
 * @property list<array<string, mixed>> $warnings
 */
class PayrollLine extends Model
{
    use BelongsToOrganization, HasUuids;

    public const MONEY = [
        'basic', 'house_rent', 'medical', 'conveyance', 'other_allowance', 'structure_gross', 'tds_monthly',
        'prorated_gross', 'absence_deduction', 'overtime_pay', 'bonus', 'commission_sales', 'commission', 'additions', 'tds', 'pf_employee', 'pf_employer',
        'advance_recovery', 'other_deductions', 'gross_earned', 'total_deductions', 'rounding', 'net_pay', 'paid_amount',
    ];

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return array_fill_keys(self::MONEY, 'decimal:2') + [
            'unpaid_days' => 'decimal:2',
            'overtime_hours' => 'decimal:2',
            'pf_enabled' => 'boolean',
            'tds_manual' => 'boolean',
            'advance_recovery_manual' => 'boolean',
            'unpaid_breakdown' => 'array',
            'attendance' => 'array',
            'warnings' => 'array',
        ];
    }

    /** @return BelongsTo<PayrollRun, $this> */
    public function run(): BelongsTo
    {
        return $this->belongsTo(PayrollRun::class, 'payroll_run_id');
    }
}
