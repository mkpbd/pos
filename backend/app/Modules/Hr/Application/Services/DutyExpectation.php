<?php

namespace App\Modules\Hr\Application\Services;

use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\RosterEntry;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;

/**
 * HR3b: resolves each employee's duty per day — the roster entry (shift / off) when there is one,
 * else the usual hours of the HR settings on the branch calendar. Attendance (clock, sheet,
 * device import, month summary) is judged against this.
 */
class DutyExpectation
{
    public function __construct(
        private readonly WorkCalendar $calendar,
        private readonly HrSettings $settings,
        private readonly OrganizationDate $date,
    ) {}

    public function on(Employee $employee, string $date): DayDuty
    {
        return $this->resolve($employee->organization_id, $employee->branch_id, [$employee->id], $date, $date)[$employee->id][$date];
    }

    /**
     * @param  list<string>  $employeeIds
     * @return array<string, array<string, DayDuty>> employee → date (Y-m-d) → duty
     */
    public function resolve(string $organizationId, string $branchId, array $employeeIds, string $from, string $to): array
    {
        if ($employeeIds === []) {
            return [];
        }
        $timezone = $this->date->timezone();
        $settings = $this->settings->get($organizationId);
        $usualMinutes = (int) Decimal::mul($settings['work_hours_per_day'], '60', 0);
        $calendar = $this->calendar->days($organizationId, $branchId, $from, $to);
        $entries = [];
        RosterEntry::query()->withoutGlobalScopes()->with('shift')
            ->where('organization_id', $organizationId)->whereIn('employee_id', $employeeIds)->whereBetween('date', [$from, $to])
            ->get()->each(function (RosterEntry $entry) use (&$entries) {
                $entries[$entry->employee_id][$entry->date->toDateString()] = $entry;
            });

        $duties = [];
        foreach ($employeeIds as $employeeId) {
            foreach ($calendar as $date => $kind) {
                /** @var RosterEntry|null $entry */
                $entry = $entries[$employeeId][$date] ?? null;
                if ($entry?->kind === 'shift' && $entry->shift !== null) {
                    [$start, $end] = $entry->shift->window($date, $timezone);
                    $duties[$employeeId][$date] = new DayDuty($date, 'shift', $entry->shift, $kind, $start, $end, $entry->shift->workMinutes());
                } elseif ($entry?->kind === 'off') {
                    $duties[$employeeId][$date] = new DayDuty($date, 'off', null, $kind, null, null, $usualMinutes);
                } else {
                    $start = CarbonImmutable::parse("{$date} {$settings['work_starts_at']}", $timezone);
                    $duties[$employeeId][$date] = new DayDuty($date, 'usual', null, $kind, $start, $start->addMinutes($usualMinutes), $usualMinutes);
                }
            }
        }

        return $duties;
    }
}
