<?php

namespace App\Modules\Hr\Application\Queries;

use App\Modules\Hr\Application\Services\DutyExpectation;
use App\Modules\Hr\Application\Services\WorkCalendar;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * A branch's attendance for a month — the contract HR2 payroll reads. Every day of each employee's
 * employment in the month resolves to one status: the attendance row, else approved leave, else
 * the calendar (holiday / weekly off), else unmarked. Employees are those currently in the branch
 * who were employed during the month. Takes the organization explicitly (no tenant context needed).
 *
 * HR3b: the default follows the duty roster — a rostered shift is a working day (unmarked until
 * marked, leave applies) even on an off day; a rostered day off counts as weekly off. Minutes
 * late and left early are summed per employee.
 */
class AttendanceSummary
{
    public const LETTERS = [
        'present' => 'P', 'late' => 'L', 'half_day' => 'H', 'absent' => 'A', 'leave' => 'LV', 'holiday' => 'HO', 'weekly_off' => 'W', 'unmarked' => '',
    ];

    public function __construct(private readonly WorkCalendar $calendar, private readonly DutyExpectation $duty) {}

    /**
     * Per employee (by name): `present`, `late`, `half_day`, `absent`, `holidays`, `weekly_off`,
     * `unmarked` (days, int); `leave_paid`, `leave_unpaid` (days, "1.5" — a half-day leave counts
     * 0.5; paid / unpaid by leave type); `worked_minutes` / `worked_hours` ("41.50"), approved
     * `overtime_minutes` / `overtime_hours`; `days_in_month`, `employment_days` (days employed in
     * the month: joined / left inside it); HR3b `late_minutes`, `early_leave` (days left before
     * the duty's end), `early_minutes`.
     *
     * @param  string  $month  YYYY-MM
     * @param  list<string>|null  $employeeIds  narrow to these employees
     * @return list<array{employee_id: string, code: string, name: string, days_in_month: int, employment_days: int, present: int, late: int, half_day: int, absent: int, leave_paid: string, leave_unpaid: string, holidays: int, weekly_off: int, unmarked: int, worked_minutes: int, worked_hours: string, overtime_minutes: int, overtime_hours: string, late_minutes: int, early_leave: int, early_minutes: int}>
     */
    public function forMonth(string $organizationId, string $branchId, string $month, ?array $employeeIds = null): array
    {
        $resolved = $this->resolve($organizationId, $branchId, $month, $employeeIds);
        $summary = [];
        foreach ($resolved['employees'] as $employee) {
            $counts = ['present' => 0, 'late' => 0, 'half_day' => 0, 'absent' => 0, 'holiday' => 0, 'weekly_off' => 0, 'unmarked' => 0];
            $leave = ['paid' => '0.0', 'unpaid' => '0.0'];
            $worked = 0;
            $overtime = 0;
            $lateMinutes = 0;
            $earlyLeave = 0;
            $earlyMinutes = 0;
            $days = array_filter($resolved['days'][$employee->id], fn ($day) => $day !== null);
            foreach ($days as $day) {
                if ($day['status'] === 'leave') {
                    $key = $day['paid'] === false ? 'unpaid' : 'paid';
                    $leave[$key] = Decimal::add($leave[$key], $day['half'] ? '0.5' : '1', 1);
                } else {
                    $counts[$day['status']]++;
                }
                $worked += $day['worked_minutes'];
                $overtime += $day['overtime_minutes'];
                $lateMinutes += $day['late_minutes'];
                $earlyLeave += $day['early_minutes'] > 0 ? 1 : 0;
                $earlyMinutes += $day['early_minutes'];
            }
            $summary[] = [
                'employee_id' => $employee->id,
                'code' => $employee->code,
                'name' => $employee->name,
                'days_in_month' => count($resolved['days'][$employee->id]),
                'employment_days' => count($days),
                'present' => $counts['present'],
                'late' => $counts['late'],
                'half_day' => $counts['half_day'],
                'absent' => $counts['absent'],
                'leave_paid' => $leave['paid'],
                'leave_unpaid' => $leave['unpaid'],
                'holidays' => $counts['holiday'],
                'weekly_off' => $counts['weekly_off'],
                'unmarked' => $counts['unmarked'],
                'worked_minutes' => $worked,
                'worked_hours' => Decimal::div((string) $worked, '60', 2),
                'overtime_minutes' => $overtime,
                'overtime_hours' => Decimal::div((string) $overtime, '60', 2),
                'late_minutes' => $lateMinutes,
                'early_leave' => $earlyLeave,
                'early_minutes' => $earlyMinutes,
            ];
        }

        return $summary;
    }

    /**
     * HR3b late / absence report: per employee the lates, minutes late, early leaves, absences and
     * unmarked days of the month, with the days behind them (late, early, half day, absent,
     * unmarked). Employees with nothing to report are left out; the worst first.
     *
     * @return list<array{employee_id: string, code: string, name: string, late: int, late_minutes: int, early_leave: int, early_minutes: int, half_day: int, absent: int, unmarked: int, days: list<array{date: string, status: string, shift: ?string, clock_in_at: ?string, clock_out_at: ?string, late_minutes: int, early_minutes: int}>}>
     */
    public function lateAbsence(string $organizationId, string $branchId, string $month): array
    {
        $resolved = $this->resolve($organizationId, $branchId, $month, null);
        $report = [];
        foreach ($resolved['employees'] as $employee) {
            $row = ['employee_id' => $employee->id, 'code' => $employee->code, 'name' => $employee->name, 'late' => 0, 'late_minutes' => 0, 'early_leave' => 0, 'early_minutes' => 0, 'half_day' => 0, 'absent' => 0, 'unmarked' => 0, 'days' => []];
            foreach ($resolved['days'][$employee->id] as $date => $day) {
                if ($day === null || $day['status'] === 'leave') {
                    continue;
                }
                if (! in_array($day['status'], ['late', 'half_day', 'absent', 'unmarked'], true) && $day['early_minutes'] === 0) {
                    continue;
                }
                if (isset($row[$day['status']])) {
                    $row[$day['status']]++;
                }
                $row['late_minutes'] += $day['late_minutes'];
                $row['early_leave'] += $day['early_minutes'] > 0 ? 1 : 0;
                $row['early_minutes'] += $day['early_minutes'];
                $row['days'][] = ['date' => $date, 'status' => $day['status'], 'shift' => $day['shift'], 'clock_in_at' => $day['clock_in_at'], 'clock_out_at' => $day['clock_out_at'], 'late_minutes' => $day['late_minutes'], 'early_minutes' => $day['early_minutes']];
            }
            if ($row['days'] !== []) {
                $report[] = $row;
            }
        }
        usort($report, fn ($a, $b) => [$b['absent'] + $b['unmarked'], $b['late'] + $b['early_leave'], $a['name']] <=> [$a['absent'] + $a['unmarked'], $a['late'] + $a['early_leave'], $b['name']]);

        return $report;
    }

    /**
     * The month sheet: employees × days with status letters (LETTERS; '' = unmarked, NULL = not
     * employed that day).
     *
     * @return array{month: string, dates: list<string>, legend: array<string, string>, employees: list<array{id: string, code: string, name: string, days: array<string, ?string>}>}
     */
    public function grid(string $organizationId, string $branchId, string $month): array
    {
        $resolved = $this->resolve($organizationId, $branchId, $month, null);

        return [
            'month' => $month,
            'dates' => $resolved['dates'],
            'legend' => array_flip(array_filter(self::LETTERS)),
            'employees' => array_map(fn ($employee) => [
                'id' => $employee->id,
                'code' => $employee->code,
                'name' => $employee->name,
                'days' => array_map(fn ($day) => $day === null ? null : self::LETTERS[$day['status']], $resolved['days'][$employee->id]),
            ], $resolved['employees']),
        ];
    }

    /**
     * @param  list<string>|null  $employeeIds
     * @return array{dates: list<string>, employees: list<object>, days: array<string, array<string, array{status: string, paid: ?bool, half: bool, worked_minutes: int, overtime_minutes: int, late_minutes: int, early_minutes: int, shift: ?string, clock_in_at: ?string, clock_out_at: ?string}|null>>}
     */
    private function resolve(string $organizationId, string $branchId, string $month, ?array $employeeIds): array
    {
        $start = CarbonImmutable::createFromFormat('!Y-m', $month);
        $from = $start->startOfMonth()->toDateString();
        $to = $start->endOfMonth()->toDateString();
        $calendar = $this->calendar->days($organizationId, $branchId, $from, $to);

        $employees = DB::table('employees')
            ->where('organization_id', $organizationId)->where('branch_id', $branchId)
            ->where('joined_on', '<=', $to)
            ->where(fn ($q) => $q->whereNull('left_on')->orWhere('left_on', '>=', $from))
            ->when($employeeIds !== null, fn ($q) => $q->whereIn('id', $employeeIds))
            ->orderBy('name')->orderBy('code')
            ->get(['id', 'code', 'name', 'joined_on', 'left_on'])->all();
        $ids = array_column($employees, 'id');
        $duties = $this->duty->resolve($organizationId, $branchId, $ids, $from, $to);

        $rows = [];
        DB::table('attendance_days as a')
            ->leftJoin('leave_requests as r', 'r.id', '=', 'a.leave_request_id')
            ->leftJoin('leave_types as t', 't.id', '=', 'r.leave_type_id')
            ->leftJoin('hr_shifts as s', 's.id', '=', 'a.shift_id')
            ->where('a.organization_id', $organizationId)->whereIn('a.employee_id', $ids)->whereBetween('a.date', [$from, $to])
            ->get(['a.employee_id', 'a.date', 'a.status', 'a.worked_minutes', 'a.overtime_minutes', 'a.late_minutes', 'a.early_minutes', 'a.clock_in_at', 'a.clock_out_at', 'r.half_day', 't.paid', 's.code as shift_code'])
            ->each(function ($row) use (&$rows) {
                $rows[$row->employee_id][substr((string) $row->date, 0, 10)] = [
                    'status' => $row->status,
                    'paid' => $row->paid === null ? null : (bool) $row->paid,
                    'half' => (bool) $row->half_day,
                    'worked_minutes' => (int) $row->worked_minutes,
                    'overtime_minutes' => (int) $row->overtime_minutes,
                    'late_minutes' => (int) $row->late_minutes,
                    'early_minutes' => (int) $row->early_minutes,
                    'shift' => $row->shift_code,
                    'clock_in_at' => $row->clock_in_at === null ? null : CarbonImmutable::parse((string) $row->clock_in_at)->toIso8601String(),
                    'clock_out_at' => $row->clock_out_at === null ? null : CarbonImmutable::parse((string) $row->clock_out_at)->toIso8601String(),
                ];
            });

        $leaves = DB::table('leave_requests as r')->join('leave_types as t', 't.id', '=', 'r.leave_type_id')
            ->where('r.organization_id', $organizationId)->whereIn('r.employee_id', $ids)->where('r.status', 'approved')
            ->where('r.starts_on', '<=', $to)->where('r.ends_on', '>=', $from)
            ->get(['r.employee_id', 'r.starts_on', 'r.ends_on', 'r.half_day', 't.paid']);

        $dates = array_keys($calendar);
        $days = [];
        foreach ($employees as $employee) {
            $joined = substr((string) $employee->joined_on, 0, 10);
            $left = $employee->left_on === null ? null : substr((string) $employee->left_on, 0, 10);
            $own = $leaves->where('employee_id', $employee->id);
            foreach ($dates as $date) {
                if ($date < $joined || ($left !== null && $date > $left)) {
                    $days[$employee->id][$date] = null;

                    continue;
                }
                $duty = $duties[$employee->id][$date];
                $leave = $duty->working()
                    ? $own->first(fn ($r) => substr((string) $r->starts_on, 0, 10) <= $date && substr((string) $r->ends_on, 0, 10) >= $date)
                    : null;
                $blank = ['worked_minutes' => 0, 'overtime_minutes' => 0, 'late_minutes' => 0, 'early_minutes' => 0, 'shift' => $duty->shift?->code, 'clock_in_at' => null, 'clock_out_at' => null];
                $days[$employee->id][$date] = $rows[$employee->id][$date] ?? match (true) {
                    $leave !== null => ['status' => 'leave', 'paid' => (bool) $leave->paid, 'half' => (bool) $leave->half_day] + $blank,
                    default => ['status' => $duty->defaultStatus() ?? 'unmarked', 'paid' => null, 'half' => false] + $blank,
                };
            }
        }

        return ['dates' => $dates, 'employees' => $employees, 'days' => $days];
    }
}
