<?php

namespace App\Modules\Hr\Application\Queries;

use App\Modules\Hr\Application\Services\HrSettings;
use App\Modules\Hr\Application\Services\WorkCalendar;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\RosterEntry;
use App\Modules\Hr\Infrastructure\Models\Shift;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;

/**
 * HR3a: the duty roster of a branch for a date range (employees × days) and one employee's own
 * roster. Days without an entry follow the HR settings (`defaults`), shown so the grid can say
 * "usual hours" or "weekly off".
 */
class DutyRoster
{
    public const MAX_DAYS = 42;

    public function __construct(
        private readonly WorkCalendar $calendar,
        private readonly HrSettings $settings,
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function grid(string $organizationId, string $branchId, string $from, string $to): array
    {
        $employees = Employee::query()->where('branch_id', $branchId)->where('joined_on', '<=', $to)
            ->where(fn ($q) => $q->whereNull('left_on')->orWhere('left_on', '>=', $from))
            ->orderBy('name')->orderBy('code')->get();
        $entries = RosterEntry::query()->where('branch_id', $branchId)->whereBetween('date', [$from, $to])
            ->whereIn('employee_id', $employees->modelKeys())->get()->groupBy('employee_id');
        // Active shifts usable here, plus any shift already on these days (even if switched off since).
        $used = $entries->flatten()->pluck('shift_id')->filter()->unique()->values()->all();
        $shifts = Shift::query()
            ->where(fn ($q) => $q->where(fn ($a) => $a->where('is_active', true)->where(fn ($w) => $w->whereNull('branch_id')->orWhere('branch_id', $branchId)))
                ->orWhereIn('id', $used))
            ->orderBy('starts_at')->orderBy('name')->get()->keyBy('id');
        $designations = DB::table('designations')->whereIn('id', $employees->pluck('designation_id')->filter()->unique()->values())->pluck('name', 'id');

        $rows = [];
        foreach ($employees as $employee) {
            $cells = [];
            $totals = ['shift_days' => 0, 'off_days' => 0, 'minutes' => 0];
            foreach ($entries[$employee->id] ?? [] as $entry) {
                $cells[$entry->date->toDateString()] = ['kind' => $entry->kind, 'shift_id' => $entry->shift_id, 'note' => $entry->note];
                if ($entry->kind === 'off') {
                    $totals['off_days']++;
                } elseif ($shift = $shifts[$entry->shift_id] ?? null) {
                    $totals['shift_days']++;
                    $totals['minutes'] += $shift->workMinutes();
                }
            }
            $rows[] = [
                'employee' => [
                    'id' => $employee->id, 'code' => $employee->code, 'name' => $employee->name, 'name_bn' => $employee->name_bn,
                    'designation' => $designations[$employee->designation_id] ?? null,
                    'joined_on' => $employee->joined_on->toDateString(), 'left_on' => $employee->left_on?->toDateString(),
                ],
                'cells' => (object) $cells,
                'totals' => [
                    'shift_days' => $totals['shift_days'],
                    'off_days' => $totals['off_days'],
                    'hours' => Decimal::div((string) $totals['minutes'], '60', 2),
                ],
            ];
        }

        return [
            'branch_id' => $branchId,
            'from' => $from,
            'to' => $to,
            'defaults' => $this->defaults($organizationId, $branchId),
            'days' => $this->days($organizationId, $branchId, $from, $to),
            'shifts' => $shifts->values()->map(fn (Shift $s) => self::presentShift($s))->all(),
            'rows' => $rows,
        ];
    }

    /**
     * One employee's days: the roster entry (with its shift) or what the HR settings give.
     *
     * @return array<string, mixed>
     */
    public function forEmployee(Employee $employee, string $from, string $to): array
    {
        $entries = RosterEntry::query()->with('shift')->where('employee_id', $employee->id)->whereBetween('date', [$from, $to])->get()
            ->keyBy(fn (RosterEntry $e) => $e->date->toDateString());
        $days = [];
        foreach ($this->days($employee->organization_id, $employee->branch_id, $from, $to) as $day) {
            $entry = $entries[$day['date']] ?? null;
            $employed = $employee->joined_on->toDateString() <= $day['date'] && ($employee->left_on === null || $employee->left_on->toDateString() >= $day['date']);
            $days[] = $day + [
                'employed' => $employed,
                'kind' => $entry->kind ?? null,
                'shift' => $entry?->shift === null ? null : self::presentShift($entry->shift),
                'note' => $entry?->note,
            ];
        }

        return [
            'employee' => ['id' => $employee->id, 'code' => $employee->code, 'name' => $employee->name, 'branch_id' => $employee->branch_id],
            'from' => $from,
            'to' => $to,
            'defaults' => $this->defaults($employee->organization_id, $employee->branch_id),
            'days' => $days,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public static function presentShift(Shift $shift): array
    {
        return [
            'id' => $shift->id,
            'branch_id' => $shift->branch_id,
            'name' => $shift->name,
            'code' => $shift->code,
            'starts_at' => $shift->start(),
            'ends_at' => $shift->end(),
            'break_minutes' => $shift->break_minutes,
            'work_minutes' => $shift->workMinutes(),
            'crosses_midnight' => $shift->crossesMidnight(),
            'color' => $shift->color,
            'is_active' => $shift->is_active,
        ];
    }

    /**
     * @return array{work_starts_at: string, work_hours_per_day: string, weekly_off_days: list<int>}
     */
    private function defaults(string $organizationId, string $branchId): array
    {
        $settings = $this->settings->get($organizationId);

        return [
            'work_starts_at' => $settings['work_starts_at'],
            'work_hours_per_day' => $settings['work_hours_per_day'],
            'weekly_off_days' => $this->settings->weeklyOffDays($organizationId, $branchId),
        ];
    }

    /**
     * @return list<array{date: string, day: ?string, holiday: ?string}>
     */
    private function days(string $organizationId, string $branchId, string $from, string $to): array
    {
        $names = DB::table('holidays')->where('organization_id', $organizationId)
            ->where(fn ($q) => $q->whereNull('branch_id')->orWhere('branch_id', $branchId))
            ->whereBetween('date', [$from, $to])->orderByRaw('branch_id IS NOT NULL')->get(['date', 'name'])
            ->mapWithKeys(fn ($h) => [substr((string) $h->date, 0, 10) => $h->name])->all();
        $days = [];
        foreach ($this->calendar->days($organizationId, $branchId, $from, $to) as $date => $kind) {
            $days[] = ['date' => $date, 'day' => $kind, 'holiday' => $kind === 'holiday' ? ($names[$date] ?? null) : null];
        }

        return $days;
    }
}
