<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Authentication\Application\Contracts\TillPins;
use App\Modules\Hr\Application\Services\DayDuty;
use App\Modules\Hr\Application\Services\DutyExpectation;
use App\Modules\Hr\Application\Services\HrSettings;
use App\Modules\Hr\Infrastructure\Models\AttendanceDay;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Contracts\Auth\Access\Authorizable;
use Illuminate\Support\Facades\DB;

/**
 * Clock in / out (the organization's day). The signed-in user clocks their own linked employee; a
 * user with `attendance.manage` may clock another linked employee of an accessible branch at the
 * counter with that person's till PIN (the PIN check and its lockout are the till's).
 *
 * HR3b: the day is judged against the duty roster (DutyExpectation): `late` after the shift's
 * start (else the HR settings' work start) plus the grace, with the minutes late kept; overtime is
 * suggested beyond the shift's working minutes; minutes left before the shift's end are kept as
 * early leave. A night shift belongs to the date it starts on: clocking in after midnight while
 * yesterday's night shift still runs, or out the next morning, writes yesterday's row.
 */
class ClockAttendance
{
    /** Minutes after a night shift's end within which clocking out still closes it. */
    private const CLOCK_OUT_GRACE = 240;

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly HrSettings $settings,
        private readonly DutyExpectation $duty,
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
        $yesterday = CarbonImmutable::parse($today)->subDay()->toDateString();
        $duties = $this->duty->resolve($organizationId, $employee->branch_id, [$employee->id], $yesterday, $today)[$employee->id];

        return DB::transaction(function () use ($organizationId, $employee, $action, $actorId, $settings, $timezone, $now, $today, $yesterday, $duties) {
            Employee::query()->whereKey($employee->id)->lockForUpdate()->first();
            $rows = AttendanceDay::query()->where('employee_id', $employee->id)->whereBetween('date', [$yesterday, $today])->get()
                ->keyBy(fn (AttendanceDay $d) => $d->date->toDateString())->all();

            if ($action === 'in') {
                // Arriving after midnight for yesterday's night shift (not yet clocked in) counts for yesterday.
                $date = $duties[$yesterday]->runningAt($now) && ($rows[$yesterday] ?? null)?->clock_in_at === null ? $yesterday : $today;
                /** @var AttendanceDay|null $day */
                $day = $rows[$date] ?? null;
                if ($day?->clock_in_at !== null) {
                    throw new BusinessRuleViolation('ALREADY_CLOCKED_IN', 'Already clocked in today at '.$day->clock_in_at->setTimezone($timezone)->format('H:i').'.', [], 409);
                }
                $duty = $duties[$date];
                $day ??= new AttendanceDay(['organization_id' => $organizationId, 'employee_id' => $employee->id, 'date' => $date]);
                $day->fill([
                    'branch_id' => $day->branch_id ?? $employee->branch_id,
                    'status' => self::isLate($duty, $now, $settings['late_after_minutes']) ? 'late' : 'present',
                    'shift_id' => $duty->shift?->id,
                    'clock_in_at' => $now,
                    'late_minutes' => $duty->lateMinutes($now),
                    'early_minutes' => 0,
                    'leave_request_id' => null,
                    'source' => 'clock',
                    'marked_by' => $actorId,
                ])->save();
                $this->audit->record('attendance.clocked_in', $day, new: ['status' => $day->status, 'clock_in_at' => $now->toIso8601String(), 'late_minutes' => $day->late_minutes], context: ['employee_id' => $employee->id, 'date' => $date]);

                return $day;
            }

            // The open row: today's, else yesterday's night shift that is still running.
            $day = $rows[$today] ?? null;
            if ($day?->clock_in_at === null || $day->clock_out_at !== null) {
                $open = $rows[$yesterday] ?? null;
                if ($open?->clock_in_at !== null && $open->clock_out_at === null && $duties[$yesterday]->runningAt($now, self::CLOCK_OUT_GRACE)) {
                    $day = $open;
                } elseif ($day?->clock_out_at !== null) {
                    throw new BusinessRuleViolation('ALREADY_CLOCKED_OUT', 'Already clocked out today at '.$day->clock_out_at->setTimezone($timezone)->format('H:i').'.', [], 409);
                } else {
                    throw new BusinessRuleViolation('NOT_CLOCKED_IN', 'Not clocked in today.');
                }
            }
            $date = $day->date->toDateString();
            $duty = $duties[$date];
            $worked = intdiv($now->getTimestamp() - $day->clock_in_at->getTimestamp(), 60);
            $day->fill([
                'clock_out_at' => $now,
                'worked_minutes' => $worked,
                'status' => $worked < $settings['half_day_after_minutes'] ? 'half_day' : $day->status,
                'early_minutes' => $duty->earlyMinutes($now),
                'suggested_overtime_minutes' => max(0, $worked - $duty->workMinutes),
                'marked_by' => $actorId,
            ])->save();
            $this->audit->record('attendance.clocked_out', $day, new: [
                'status' => $day->status,
                'clock_out_at' => $now->toIso8601String(),
                'worked_minutes' => $worked,
                'early_minutes' => $day->early_minutes,
                'suggested_overtime_minutes' => $day->suggested_overtime_minutes,
            ], context: ['employee_id' => $employee->id, 'date' => $date]);

            return $day;
        });
    }

    public static function isLate(DayDuty $duty, CarbonImmutable $clockIn, int $graceMinutes): bool
    {
        return $duty->start !== null && $clockIn->gt($duty->start->addMinutes($graceMinutes));
    }
}
