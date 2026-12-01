<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\EmployeeAdvance;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * HR2 §5: giving an employee a salary advance or loan (ADV-000001; posted as employee_advance:
 * Dr employee advances / Cr the money account) and cancelling one while nothing is recovered
 * (the reverse journal, employee_advance_cancellation).
 */
class ManageAdvances
{
    public function __construct(
        private readonly SequenceGenerator $sequences,
        private readonly AuditTrail $audit,
        private readonly JournalPoster $journals,
    ) {}

    /**
     * @param  array{employee_id: string, kind: string, amount: string, given_on: string, method: string, reference?: ?string, installment_amount: string, start_period: string, reason?: ?string}  $data
     */
    public function give(TenantUser $actor, Employee $employee, array $data): EmployeeAdvance
    {
        if (! $employee->isEmployed()) {
            throw new BusinessRuleViolation('EMPLOYEE_ALREADY_LEFT', 'This employee has left the company.');
        }
        $amount = Decimal::round((string) $data['amount'], 2);
        $installment = Decimal::round((string) $data['installment_amount'], 2);
        if (Decimal::compare($installment, $amount) > 0) {
            throw ValidationException::withMessages(['installment_amount' => ['The installment cannot be more than the amount.']]);
        }

        return DB::transaction(function () use ($actor, $employee, $data, $amount, $installment) {
            $advance = EmployeeAdvance::query()->create([
                'organization_id' => $employee->organization_id,
                'employee_id' => $employee->id,
                'branch_id' => $employee->branch_id,
                'number' => $this->sequences->next($employee->organization_id, 'employee_advance', 'ADV-'),
                'kind' => $data['kind'],
                'amount' => $amount,
                'given_on' => $data['given_on'],
                'method' => $data['method'],
                'reference' => filled($data['reference'] ?? null) ? trim((string) $data['reference']) : null,
                'installment_amount' => $installment,
                'start_period' => $data['start_period'],
                'reason' => filled($data['reason'] ?? null) ? trim((string) $data['reason']) : null,
                'created_by' => (string) $actor->getAuthIdentifier(),
            ]);
            $this->audit->record('payroll.advance_given', $advance, new: [
                'number' => $advance->number,
                'employee_id' => $employee->id,
                'kind' => $advance->kind,
                'amount' => $amount,
                'installment_amount' => $installment,
                'start_period' => $advance->start_period,
                'method' => $advance->method,
            ]);
            $this->journals->queue('employee_advance', $advance->id);

            return $advance;
        });
    }

    /**
     * @throws BusinessRuleViolation ADVANCE_NOT_CANCELLABLE
     */
    public function cancel(TenantUser $actor, EmployeeAdvance $advance, ?string $reason): EmployeeAdvance
    {
        return DB::transaction(function () use ($actor, $advance, $reason) {
            $advance = EmployeeAdvance::query()->whereKey($advance->id)->lockForUpdate()->firstOrFail();
            if ($advance->status !== 'open' || ! Decimal::isZero((string) $advance->recovered_amount)
                || DB::table('advance_recoveries')->where('employee_advance_id', $advance->id)->whereNull('reversed_at')->exists()) {
                throw new BusinessRuleViolation('ADVANCE_NOT_CANCELLABLE', 'Only an open advance with nothing recovered can be cancelled.');
            }
            $advance->fill(['status' => 'cancelled', 'cancelled_by' => (string) $actor->getAuthIdentifier(), 'cancelled_at' => now()])->save();
            $this->audit->record('payroll.advance_cancelled', $advance, ['status' => 'open'], ['status' => 'cancelled'], ['number' => $advance->number, 'amount' => (string) $advance->amount, 'reason' => $reason]);
            $this->journals->queue('employee_advance_cancellation', $advance->id);

            return $advance;
        });
    }
}
