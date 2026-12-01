<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Hr\Application\Services\HrNotifier;
use App\Modules\Hr\Application\Services\LeaveBalances;
use App\Modules\Hr\Application\Services\WorkCalendar;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\LeaveRequest;
use App\Modules\Hr\Infrastructure\Models\LeaveType;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Contracts\Auth\Access\Authorizable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * A leave request: an employee for themselves (`leave.request`, linked user) or a manager for any
 * employee of an accessible branch (`leave.approve`). Days are the working days of the range
 * (weekly off days and holidays left out; 0.5 for a half day). Refused when it overlaps another
 * pending / approved request or exceeds the balance of a limited type (LEAVE_BALANCE_EXCEEDED).
 */
class RequestLeave
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly WorkCalendar $calendar,
        private readonly LeaveBalances $balances,
        private readonly HrNotifier $notifier,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{employee_id?: ?string, leave_type_id: string, starts_on: string, ends_on: string, half_day?: bool, reason?: ?string}  $data
     */
    public function __invoke(TenantUser&Authorizable $actor, array $data): LeaveRequest
    {
        $organizationId = $this->tenant->requireOrganization();
        $employee = self::employeeFor($actor, $data['employee_id'] ?? null);
        $type = LeaveType::query()->whereKey($data['leave_type_id'])->where('is_active', true)->first()
            ?? throw ValidationException::withMessages(['leave_type_id' => ['The selected leave type does not exist.']]);
        if (! $employee->isEmployed()) {
            throw new BusinessRuleViolation('EMPLOYEE_ALREADY_LEFT', 'This employee has left the company.');
        }
        $half = (bool) ($data['half_day'] ?? false);
        if ($half && $data['starts_on'] !== $data['ends_on']) {
            throw ValidationException::withMessages(['half_day' => ['A half day is a single day.']]);
        }
        $working = count($this->calendar->workingDays($organizationId, $employee->branch_id, $data['starts_on'], $data['ends_on']));
        if ($working === 0) {
            throw new BusinessRuleViolation('NO_WORKING_DAYS', 'The dates fall on weekly off days or holidays only.');
        }
        $days = $half ? '0.5' : $working.'.0';

        return DB::transaction(function () use ($actor, $organizationId, $employee, $type, $data, $half, $days) {
            Employee::query()->whereKey($employee->id)->lockForUpdate()->first();
            self::refuseOverlap($employee->id, $data['starts_on'], $data['ends_on']);
            $available = $this->balances->available($organizationId, $employee, $type, (int) substr($data['starts_on'], 0, 4));
            if ($available !== null && Decimal::compare($days, $available) > 0) {
                throw self::balanceExceeded($type, $available, $days);
            }

            $request = LeaveRequest::query()->create([
                'organization_id' => $organizationId,
                'employee_id' => $employee->id,
                'leave_type_id' => $type->id,
                'starts_on' => $data['starts_on'],
                'ends_on' => $data['ends_on'],
                'half_day' => $half,
                'days' => $days,
                'reason' => filled($data['reason'] ?? null) ? trim((string) $data['reason']) : null,
                'requested_by' => (string) $actor->getAuthIdentifier(),
            ]);
            $this->audit->record('leave.requested', $request, new: [
                'employee_id' => $employee->id,
                'leave_type' => $type->code,
                'starts_on' => $data['starts_on'],
                'ends_on' => $data['ends_on'],
                'days' => $days,
            ]);
            $this->notifier->leaveRequested($request, $employee, $type);

            return $request;
        });
    }

    /**
     * The employee a request is for: the actor's own (linked, `leave.request`), or — with
     * `leave.approve` and access to the branch — any employee.
     */
    public static function employeeFor(TenantUser&Authorizable $actor, ?string $employeeId): Employee
    {
        $own = Employee::query()->where('user_id', (string) $actor->getAuthIdentifier())->first();
        if ($employeeId === null || $employeeId === $own?->id) {
            if ($own === null) {
                throw new BusinessRuleViolation('NOT_LINKED_EMPLOYEE', 'Your account is not linked to an employee.');
            }
            if (! $actor->can('leave.request') && ! $actor->can('leave.approve')) {
                throw new AuthorizationException('This action is unauthorized.');
            }

            return $own;
        }
        $employee = Employee::query()->find($employeeId);
        if ($employee === null || ! $actor->canAccessBranch($employee->branch_id)) {
            throw ValidationException::withMessages(['employee_id' => ['The selected employee does not exist.']]);
        }
        if (! $actor->can('leave.approve')) {
            throw new AuthorizationException('This action is unauthorized.');
        }

        return $employee;
    }

    public static function refuseOverlap(string $employeeId, string $from, string $to, ?string $exceptId = null): void
    {
        $overlap = LeaveRequest::query()->where('employee_id', $employeeId)->whereIn('status', ['pending', 'approved'])
            ->where('starts_on', '<=', $to)->where('ends_on', '>=', $from)
            ->when($exceptId !== null, fn ($q) => $q->whereKeyNot($exceptId))
            ->exists();
        if ($overlap) {
            throw new BusinessRuleViolation('LEAVE_OVERLAP', 'These dates overlap another pending or approved leave request.');
        }
    }

    public static function balanceExceeded(LeaveType $type, string $available, string $days): BusinessRuleViolation
    {
        return new BusinessRuleViolation(
            'LEAVE_BALANCE_EXCEEDED',
            "Only {$available} day(s) of {$type->name} left.",
            ['balance' => $available, 'requested' => $days, 'leave_type_id' => $type->id],
        );
    }
}
