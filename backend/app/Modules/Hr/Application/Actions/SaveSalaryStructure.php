<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\SalaryStructure;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * HR2 §2: a new salary structure of an employee from a date (the history is kept; one per date —
 * the same date again replaces it). Refused (PAYROLL_LOCKED_MONTH) on or before the last month of
 * an approved salary run with a line of the employee: that month's pay is settled.
 */
class SaveSalaryStructure
{
    public function __construct(private readonly AuditTrail $audit) {}

    /**
     * @param  array{effective_from: string, basic: string, house_rent?: ?string, medical?: ?string, conveyance?: ?string, other_allowance?: ?string, tds_monthly?: ?string, pf_enabled?: bool, notes?: ?string}  $data
     */
    public function __invoke(TenantUser $actor, Employee $employee, array $data): SalaryStructure
    {
        return DB::transaction(function () use ($actor, $employee, $data) {
            // Serialises with payroll approvals of the employee's runs.
            Employee::query()->whereKey($employee->id)->lockForUpdate()->first();
            $locked = DB::table('payroll_lines as l')->join('payroll_runs as r', 'r.id', '=', 'l.payroll_run_id')
                ->where('l.employee_id', $employee->id)->where('r.kind', 'salary')->whereIn('r.status', ['approved', 'paid'])
                ->max('r.period');
            if ($locked !== null && $data['effective_from'] <= CarbonImmutable::createFromFormat('!Y-m', (string) $locked)->endOfMonth()->toDateString()) {
                throw new BusinessRuleViolation('PAYROLL_LOCKED_MONTH', "The salary of {$locked} is approved; a new salary can start from the next month.", ['locked_period' => (string) $locked], 422);
            }

            $values = ['basic' => Decimal::round((string) $data['basic'], 2)];
            foreach (['house_rent', 'medical', 'conveyance', 'other_allowance', 'tds_monthly'] as $key) {
                $values[$key] = Decimal::round((string) ($data[$key] ?? '0'), 2);
            }
            $values['pf_enabled'] = (bool) ($data['pf_enabled'] ?? false);
            $values['notes'] = filled($data['notes'] ?? null) ? trim((string) $data['notes']) : null;

            $structure = SalaryStructure::query()->where('employee_id', $employee->id)->where('effective_from', $data['effective_from'])->first();
            $before = $structure === null ? [] : $this->figures($structure);
            $structure ??= new SalaryStructure(['organization_id' => $employee->organization_id, 'employee_id' => $employee->id, 'effective_from' => $data['effective_from']]);
            $structure->fill($values + ['created_by' => (string) $actor->getAuthIdentifier()])->save();
            $this->audit->record('payroll.structure_saved', $structure, $before, $this->figures($structure), ['employee_id' => $employee->id]);

            return $structure;
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function figures(SalaryStructure $structure): array
    {
        return [
            'effective_from' => $structure->effective_from->toDateString(),
            'basic' => (string) $structure->basic,
            'house_rent' => (string) $structure->house_rent,
            'medical' => (string) $structure->medical,
            'conveyance' => (string) $structure->conveyance,
            'other_allowance' => (string) $structure->other_allowance,
            'gross' => $structure->gross(),
            'tds_monthly' => (string) $structure->tds_monthly,
            'pf_enabled' => (bool) $structure->pf_enabled,
        ];
    }
}
