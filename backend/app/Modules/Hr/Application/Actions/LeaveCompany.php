<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * An employee resigns or is terminated: status, last day and reason. The record (and its
 * attendance and leave history) is kept.
 */
class LeaveCompany
{
    public function __construct(private readonly AuditTrail $audit) {}

    public function __invoke(Employee $employee, string $leftOn, string $status, string $reason): Employee
    {
        if (! $employee->isEmployed()) {
            throw new BusinessRuleViolation('EMPLOYEE_ALREADY_LEFT', 'This employee has already left the company.');
        }
        if ($leftOn < $employee->joined_on->toDateString()) {
            throw ValidationException::withMessages(['left_on' => ['The last day cannot be before the joining date.']]);
        }

        return DB::transaction(function () use ($employee, $leftOn, $status, $reason) {
            $before = ['status' => $employee->status, 'left_on' => null];
            $employee->fill(['left_on' => $leftOn, 'status' => $status, 'leaving_reason' => $reason])->save();
            $this->audit->record('employee.left', $employee, $before, ['status' => $status, 'left_on' => $leftOn], ['reason' => $reason]);

            return $employee;
        });
    }
}
