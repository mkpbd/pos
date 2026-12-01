<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Authentication\Application\Contracts\TillPins;
use App\Modules\Hr\Application\Services\HrSettings;
use App\Modules\Hr\Infrastructure\Models\AttendanceDay;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Contracts\Auth\Access\Authorizable;
use Illuminate\Support\Facades\DB;

/**
 * Clock in / out for today (the organization's day). The signed-in user clocks their own linked
 * employee; a user with `attendance.manage` may clock another linked employee of an accessible
 * branch at the counter with that person's till PIN (the PIN check and its lockout are the till's).
 *
 * In: today's row becomes `present`, or `late` after work start + grace (source `clock`); a second
 * clock-in is refused. Out: worked minutes; `half_day` below `half_day_after_minutes`; overtime
 * beyond the working hours is stored as suggested (approved on the sheet).
 */
class ClockAttendance
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly HrSettings $settings,
        private readonly TillPins $pins,
        private readonly OrganizationDate $date,
        private readonly AuditTrail $audit,
    ) {}

    public function __invoke(TenantUser $actor, string $action, ?string $pin, ?string $employeeId): AttendanceDay
    {
        $organizationId = $this->tenant->requireOrganization();
        $actorId = (string) $actor->getAuthIdentifier();
        $employee = $employeeId === null
            ? Employee::query()->where('user_id', $actorId)->first()
            : Employee::query()->find($employeeId);
        if ($employee === null || $employee->user_id === null) {
            throw new BusinessRuleViolation('NOT_LINKED_EMPLOYEE', $employeeId === null
                ? 'Your account is not linked to an employee.'
                : 'This employee has no sign-in user, so they cannot clock in with a PIN.');
        }
        if ($employee->user_id !== $actorId) {
            if (! $actor instanceof Authorizable || ! $actor->can('attendance.manage') || ! $actor->canAccessBranch($employee->branch_id)) {
                throw new AuthorizationException('This action is unauthorized.');
            }
            if (blank($pin)) {
                throw new BusinessRuleViolation('PIN_REQUIRED', "Enter the employee's till PIN.");
            }
        }
        if (! $employee->isEmployed()) {
            throw new BusinessRuleViolation('EMPLOYEE_ALREADY_LEFT', 'This employee has left the company.');
        }
        if (filled($pin)) {
            $this->pins->verify($organizationId, $employee->user_id, (string) $pin);
        }

        $settings = $this->settings->get($organizationId);
        $timezone = $this->date->timezone();
        $now = CarbonImmutable::now();
        $today = $now->setTimezone($timezone)->toDateString();

        return DB::transaction(function () use ($organizationId, $employee, $action, $actorId, $settings, $timezone, $now, $today) {
            Employee::query()->whereKey($employee->id)->lockForUpdate()->first();
            /** @var AttendanceDay|null $day */
            $day = AttendanceDay::query()->where('employee_id', $employee->id)->where('date', $today)->first();

            if ($action === 'in') {
                if ($day?->clock_in_at !== null) {
                    throw new BusinessRuleViolation('ALREADY_CLOCKED_IN', 'Already clocked in today at '.$day->clock_in_at->setTimezone($timezone)->format('H:i').'.', [], 409);
                }
                $lateAfter = CarbonImmutable::parse($today.' '.$settings['work_starts_at'], $timezone)->addMinutes($settings['late_after_minutes']);
                $day ??= new AttendanceDay(['organization_id' => $organizationId, 'employee_id' => $employee->id, 'date' => $today]);
                $day->fill([
                    'branch_id' => $day->branch_id ?? $employee->branch_id,
                    'status' => $now->gt($lateAfter) ? 'late' : 'present',
                    'clock_in_at' => $now,
                    'leave_request_id' => null,
                    'source' => 'clock',
                    'marked_by' => $actorId,
                ])->save();
                $this->audit->record('attendance.clocked_in', $day, new: ['status' => $day->status, 'clock_in_at' => $now->toIso8601String()], context: ['employee_id' => $employee->id, 'date' => $today]);

                return $day;
            }

            if ($day?->clock_in_at === null) {
                throw new BusinessRuleViolation('NOT_CLOCKED_IN', 'Not clocked in today.');
            }
            if ($day->clock_out_at !== null) {
                throw new BusinessRuleViolation('ALREADY_CLOCKED_OUT', 'Already clocked out today at '.$day->clock_out_at->setTimezone($timezone)->format('H:i').'.', [], 409);
            }
            $worked = intdiv($now->getTimestamp() - $day->clock_in_at->getTimestamp(), 60);
            $workMinutes = (int) Decimal::mul($settings['work_hours_per_day'], '60', 0);
            $day->fill([
                'clock_out_at' => $now,
                'worked_minutes' => $worked,
                'status' => $worked < $settings['half_day_after_minutes'] ? 'half_day' : $day->status,
                'suggested_overtime_minutes' => max(0, $worked - $workMinutes),
                'marked_by' => $actorId,
            ])->save();
            $this->audit->record('attendance.clocked_out', $day, new: [
                'status' => $day->status,
                'clock_out_at' => $now->toIso8601String(),
                'worked_minutes' => $worked,
                'suggested_overtime_minutes' => $day->suggested_overtime_minutes,
            ], context: ['employee_id' => $employee->id, 'date' => $today]);

            return $day;
        });
    }
}
