<?php

namespace App\Modules\Hr\Application\Queries;

use App\Modules\Hr\Application\Services\DutyExpectation;
use App\Modules\Hr\Application\Services\WorkCalendar;
use App\Modules\Hr\Infrastructure\Models\AttendanceDay;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\LeaveRequest;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The daily attendance sheet of a branch: every employee employed that day with the day's row,
 * or the default (approved leave, holiday, weekly off; otherwise unmarked = NULL). HR3b: each
 * row carries the employee's duty for the day (the rostered shift / day off, else the usual
 * hours), which decides the default: a rostered shift is a working day even on an off day.
 */
class AttendanceSheet
{
    public function __construct(private readonly WorkCalendar $calendar, private readonly DutyExpectation $duty) {}

    /**
     * @return Collection<int, Employee>
     */
    public static function employees(string $branchId, string $date): Collection
    {
        return Employee::query()->where('branch_id', $branchId)->where('joined_on', '<=', $date)
            ->where(fn ($q) => $q->whereNull('left_on')->orWhere('left_on', '>=', $date))
            ->orderBy('name')->orderBy('code')->get();
    }

    /**
     * @return array{branch_id: string, date: string, day: ?string, holiday: ?string, rows: list<array<string, mixed>>}
     */
    public function get(string $organizationId, string $branchId, string $date): array
    {
        $employees = self::employees($branchId, $date);
        $rows = AttendanceDay::query()->whereIn('employee_id', $employees->modelKeys())->where('date', $date)->get()->keyBy('employee_id');
        $day = $this->calendar->days($organizationId, $branchId, $date, $date)[$date];
        $duties = $this->duty->resolve($organizationId, $branchId, $employees->modelKeys(), $date, $date);
        $leaves = LeaveRequest::query()->whereIn('employee_id', $employees->modelKeys())->where('status', 'approved')
            ->where('starts_on', '<=', $date)->where('ends_on', '>=', $date)->get()->keyBy('employee_id');
        $designations = DB::table('designations')->whereIn('id', $employees->pluck('designation_id')->filter()->unique()->values())->pluck('name', 'id');

        return [
            'branch_id' => $branchId,
            'date' => $date,
            'day' => $day,
            'holiday' => $day === 'holiday'
                ? DB::table('holidays')->where('organization_id', $organizationId)->where(fn ($q) => $q->whereNull('branch_id')->orWhere('branch_id', $branchId))->where('date', $date)->value('name')
                : null,
            'rows' => $employees->map(function (Employee $e) use ($rows, $date, $duties, $leaves, $designations) {
                /** @var AttendanceDay|null $row */
                $row = $rows[$e->id] ?? null;
                $duty = $duties[$e->id][$date];
                $default = $duty->working() && isset($leaves[$e->id]) ? 'leave' : $duty->defaultStatus();

                return [
                    'employee' => ['id' => $e->id, 'code' => $e->code, 'name' => $e->name, 'name_bn' => $e->name_bn, 'designation' => $designations[$e->designation_id] ?? null, 'linked' => $e->user_id !== null],
                    'marked' => $row !== null,
                    'status' => $row->status ?? $default,
                    'default_status' => $default,
                    'duty' => $duty->present(),
                    'clock_in_at' => $row?->clock_in_at?->toIso8601String(),
                    'clock_out_at' => $row?->clock_out_at?->toIso8601String(),
                    'worked_minutes' => $row?->worked_minutes,
                    'late_minutes' => $row->late_minutes ?? 0,
                    'early_minutes' => $row->early_minutes ?? 0,
                    'suggested_overtime_minutes' => $row->suggested_overtime_minutes ?? 0,
                    'overtime_minutes' => $row->overtime_minutes ?? 0,
                    'source' => $row?->source,
                    'note' => $row?->note,
                    'corrected_at' => $row?->corrected_at?->toIso8601String(),
                    'leave_request_id' => $row?->leave_request_id ?? $leaves[$e->id]->id ?? null,
                ];
            })->values()->all(),
        ];
    }
}
