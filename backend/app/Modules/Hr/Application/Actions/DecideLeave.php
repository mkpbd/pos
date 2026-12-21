<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Hr\Application\Services\HrNotifier;
use App\Modules\Hr\Application\Services\LeaveBalances;
use App\Modules\Hr\Application\Services\WorkCalendar;
use App\Modules\Hr\Infrastructure\Models\AttendanceDay;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\LeaveRequest;
use App\Modules\Hr\Infrastructure\Models\LeaveType;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Contracts\Auth\Access\Authorizable;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Approve / reject a pending leave request (`leave.approve`, branch access), or cancel one (the
 * employee themselves, or `leave.approve`). Approving re-checks the balance and writes `leave`
 * attendance rows for the working days (days the employee already clocked in are left alone) in
 * the same transaction; cancelling an approved request removes them — only the days after today
 * for the employee, all of them with `leave.approve`.
 */
class DecideLeave
{
    public function __construct(
        private readonly WorkCalendar $calendar,
        private readonly LeaveBalances $balances,
        private readonly OrganizationDate $today,
        private readonly HrNotifier $notifier,
        private readonly AuditTrail $audit,
        private readonly UserDirectory $users,
    ) {}

    public function approve(TenantUser&Authorizable $actor, LeaveRequest $request, ?string $note): LeaveRequest
    {
        $employee = $this->approverOf($actor, $request);
        $this->refuseSelfApproval($actor, $employee);

        return DB::transaction(function () use ($actor, $request, $employee, $note) {
            $request = $this->lockPending($request, $employee);
            $type = LeaveType::query()->findOrFail($request->leave_type_id);
            $available = $this->balances->available($request->organization_id, $employee, $type, (int) $request->starts_on->format('Y'), $request->days);
            if ($available !== null && Decimal::compare($request->days, $available) > 0) {
                throw RequestLeave::balanceExceeded($type, $available, $request->days);
            }
            $this->decide($actor, $request, 'approved', $note);

            $dates = $this->calendar->workingDays($request->organization_id, $employee->branch_id, $request->starts_on->toDateString(), $request->ends_on->toDateString());
            $existing = AttendanceDay::query()->where('employee_id', $employee->id)->whereIn('date', $dates)->lockForUpdate()->get()
                ->keyBy(fn (AttendanceDay $d) => $d->date->toDateString());
            foreach ($dates as $date) {
                $day = $existing[$date] ?? new AttendanceDay(['organization_id' => $request->organization_id, 'employee_id' => $employee->id, 'date' => $date, 'branch_id' => $employee->branch_id]);
                if ($day->clock_in_at !== null) {
                    continue;
                }
                $day->fill(['status' => 'leave', 'leave_request_id' => $request->id, 'source' => 'leave', 'marked_by' => (string) $actor->getAuthIdentifier()])->save();
            }
            $this->notifier->leaveDecided($request, $employee, $type);

            return $request;
        });
    }

    public function reject(TenantUser&Authorizable $actor, LeaveRequest $request, ?string $note): LeaveRequest
    {
        $employee = $this->approverOf($actor, $request);

        return DB::transaction(function () use ($actor, $request, $employee, $note) {
            $request = $this->lockPending($request, $employee);
            $this->decide($actor, $request, 'rejected', $note);
            $this->notifier->leaveDecided($request, $employee, LeaveType::query()->findOrFail($request->leave_type_id));

            return $request;
        });
    }

    public function cancel(TenantUser&Authorizable $actor, LeaveRequest $request, ?string $note): LeaveRequest
    {
        $employee = Employee::query()->findOrFail($request->employee_id);
        $approver = $actor->can('leave.approve') && $actor->canAccessBranch($employee->branch_id);
        if (! $approver && $employee->user_id !== (string) $actor->getAuthIdentifier()) {
            throw $actor->canAccessBranch($employee->branch_id) ? new AuthorizationException('This action is unauthorized.') : new NotFoundHttpException;
        }

        return DB::transaction(function () use ($actor, $request, $employee, $note, $approver) {
            Employee::query()->whereKey($employee->id)->lockForUpdate()->first();
            $request = LeaveRequest::query()->lockForUpdate()->findOrFail($request->id);
            if (! in_array($request->status, ['pending', 'approved'], true)) {
                throw new BusinessRuleViolation('LEAVE_NOT_CANCELLABLE', 'Only pending or approved leave can be cancelled.');
            }
            $removed = 0;
            if ($request->status === 'approved') {
                $removed = AttendanceDay::query()->where('leave_request_id', $request->id)->where('status', 'leave')
                    ->when(! $approver, fn ($q) => $q->where('date', '>', $this->today->today()))
                    ->delete();
            }
            $this->decide($actor, $request, 'cancelled', $note, ['attendance_rows_removed' => $removed]);

            return $request;
        });
    }

    private function approverOf(TenantUser&Authorizable $actor, LeaveRequest $request): Employee
    {
        $employee = Employee::query()->findOrFail($request->employee_id);
        if (! $actor->canAccessBranch($employee->branch_id)) {
            throw new NotFoundHttpException;
        }
        if (! $actor->can('leave.approve')) {
            throw new AuthorizationException('This action is unauthorized.');
        }

        return $employee;
    }

    /**
     * HR-01: someone else approves a manager's own leave; only the Organization Admin, who has
     * nobody above them, may approve their own.
     *
     * @throws BusinessRuleViolation SELF_APPROVAL
     */
    private function refuseSelfApproval(TenantUser $actor, Employee $employee): void
    {
        $actorId = (string) $actor->getAuthIdentifier();
        if ($employee->user_id !== null && $employee->user_id === $actorId
            && ! $this->users->isOrganizationAdmin($employee->organization_id, $actorId)) {
            throw new BusinessRuleViolation('SELF_APPROVAL', 'You cannot approve your own leave; someone else must approve it.');
        }
    }

    private function lockPending(LeaveRequest $request, Employee $employee): LeaveRequest
    {
        Employee::query()->whereKey($employee->id)->lockForUpdate()->first();
        $request = LeaveRequest::query()->lockForUpdate()->findOrFail($request->id);
        if ($request->status !== 'pending') {
            throw new BusinessRuleViolation('LEAVE_NOT_PENDING', 'This leave request has already been decided.');
        }

        return $request;
    }

    /**
     * @param  array<string, mixed>  $context
     */
    private function decide(TenantUser $actor, LeaveRequest $request, string $status, ?string $note, array $context = []): void
    {
        $before = $request->status;
        $request->fill([
            'status' => $status,
            'decided_by' => (string) $actor->getAuthIdentifier(),
            'decided_at' => now(),
            'decision_note' => filled($note) ? trim((string) $note) : null,
        ])->save();
        $this->audit->record('leave.'.$status, $request, ['status' => $before], ['status' => $status], $context + ['employee_id' => $request->employee_id]);
    }
}
