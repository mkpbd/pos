<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Application\Actions\ClockAttendance;
use App\Modules\Hr\Application\Actions\ImportAttendancePunches;
use App\Modules\Hr\Application\Actions\SaveAttendanceSheet;
use App\Modules\Hr\Application\Queries\AttendanceSheet;
use App\Modules\Hr\Application\Queries\AttendanceSummary;
use App\Modules\Hr\Application\Services\DutyExpectation;
use App\Modules\Hr\Infrastructure\Models\AttendanceDay;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Attendance: the daily sheet of a branch, saving it, clock in / out, the month summary and the
 * month sheet (employees × days), and the signed-in user's own clock status. HR3b: a fingerprint
 * device's punch CSV import and the late / absence report; every day is judged against the duty
 * roster.
 */
class AttendanceController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
    ) {}

    /**
     * Daily sheet
     *
     * `branch_id`, `date` (default today). Each row: the employee, the day's status (or the
     * default: leave / holiday / weekly_off; NULL = unmarked), the day's `duty` (rostered shift /
     * day off / usual hours), clock times, worked, late and early-leave minutes, suggested and
     * approved overtime, and `corrected_at` when the clock times were changed by hand.
     */
    public function index(Request $request, AttendanceSheet $sheet, OrganizationDate $today): JsonResponse
    {
        $data = $request->validate(['branch_id' => ['required', 'uuid'], 'date' => ['sometimes', 'date_format:Y-m-d']]);
        $this->assertBranch($request, $data['branch_id']);

        return ApiResponse::success($sheet->get($this->tenant->requireOrganization(), $data['branch_id'], $data['date'] ?? $today->today()));
    }

    /**
     * Save the daily sheet
     *
     * `{branch_id, date, rows: [{employee_id, status, clock_in_at?, clock_out_at?, overtime_minutes?, note?}]}`.
     * Not for future dates; past days may be corrected. Changing the clock times of a row the clock
     * or a device wrote needs a `note` (the reason; 422 on `rows.N.note`) and marks the row as
     * corrected. Returns the sheet and `meta.changed`.
     */
    public function save(Request $request, SaveAttendanceSheet $save, AttendanceSheet $sheet): JsonResponse
    {
        $data = $request->validate([
            'branch_id' => ['required', 'uuid'],
            'date' => ['required', 'date_format:Y-m-d'],
            'rows' => ['required', 'array', 'min:1', 'max:500'],
            'rows.*.employee_id' => ['required', 'uuid', 'distinct'],
            'rows.*.status' => ['required', Rule::in(AttendanceDay::STATUSES)],
            'rows.*.clock_in_at' => ['sometimes', 'nullable', 'date'],
            'rows.*.clock_out_at' => ['sometimes', 'nullable', 'date'],
            'rows.*.overtime_minutes' => ['sometimes', 'nullable', 'integer', 'between:0,1440'],
            'rows.*.note' => ['sometimes', 'nullable', 'string', 'max:255'],
        ]);
        $this->assertBranch($request, $data['branch_id']);
        $changed = $save($request->user(), $data['branch_id'], $data['date'], $data['rows']);

        return ApiResponse::success($sheet->get($this->tenant->requireOrganization(), $data['branch_id'], $data['date']), meta: ['changed' => $changed]);
    }

    /**
     * Clock in / out
     *
     * `{action: in|out, pin?, employee_id?}`. Without `employee_id` the signed-in user clocks their
     * own linked employee (the PIN, when sent, is checked). With another employee's `employee_id`
     * (needs `attendance.manage`) that employee's till PIN is required.
     */
    public function clock(Request $request, ClockAttendance $clock): JsonResponse
    {
        $data = $request->validate([
            'action' => ['required', Rule::in(['in', 'out'])],
            'pin' => ['sometimes', 'nullable', 'string', 'max:12'],
            'employee_id' => ['sometimes', 'nullable', 'uuid'],
        ]);
        $day = $clock($request->user(), $data['action'], $data['pin'] ?? null, $data['employee_id'] ?? null);

        return ApiResponse::success($this->presentDay($day));
    }

    /**
     * My clock status
     *
     * The signed-in user's linked employee (NULL when not linked), today's duty (HR3b: the rostered
     * shift or the usual hours) and today's attendance row — or yesterday's, while yesterday's
     * night shift is still open (clocked in, not yet out).
     */
    public function me(Request $request, OrganizationDate $today, DutyExpectation $duty): JsonResponse
    {
        $employee = Employee::query()->where('user_id', (string) $request->user()->getAuthIdentifier())->first();
        $date = $today->today();
        $day = null;
        $todayDuty = null;
        if ($employee !== null) {
            $yesterday = CarbonImmutable::parse($date)->subDay()->toDateString();
            $rows = AttendanceDay::query()->with('shift')->where('employee_id', $employee->id)->whereBetween('date', [$yesterday, $date])->get()->keyBy(fn (AttendanceDay $d) => $d->date->toDateString())->all();
            $open = $rows[$yesterday] ?? null;
            $day = $rows[$date] ?? ($open?->clock_in_at !== null && $open->clock_out_at === null && $open->shift?->crossesMidnight() ? $open : null);
            $todayDuty = $duty->on($employee, $date)->present();
        }

        return ApiResponse::success([
            'employee' => $employee === null ? null : ['id' => $employee->id, 'code' => $employee->code, 'name' => $employee->name, 'branch_id' => $employee->branch_id, 'status' => $employee->status],
            'date' => $date,
            'duty' => $todayDuty,
            'today' => $day === null ? null : $this->presentDay($day),
        ]);
    }

    /**
     * Import device punches (HR3b)
     *
     * Multipart `branch_id`, `file` (CSV ≤ 5 MB, ≤ 20 000 punches: an employee column — the
     * employee code or the device user number — a time column, optionally an in/out column),
     * `dry_run` (default false: check only). Punches are grouped per employee and duty day (night
     * shifts span midnight); the first clocks in, the last clocks out; the day is judged against
     * the roster. Rows on leave or corrected by hand are skipped. Returns the counts, the unknown
     * ids, unreadable lines and a preview (≤ 200 days). Errors (422): `IMPORT_BAD_HEADERS`,
     * `IMPORT_EMPTY`, `IMPORT_TOO_MANY_ROWS`, `IMPORT_INVALID` (over 62 days), `IMPORT_BAD_FILE`.
     */
    public function import(Request $request, ImportAttendancePunches $import): JsonResponse
    {
        $data = $request->validate([
            'branch_id' => ['required', 'uuid'],
            'file' => ['required', 'file', 'max:5120', 'extensions:csv,txt'],
            'dry_run' => ['sometimes', 'boolean'],
        ]);
        $this->assertBranch($request, $data['branch_id']);

        return ApiResponse::success($import($request->user(), $data['branch_id'], $request->file('file'), (bool) ($data['dry_run'] ?? false)));
    }

    /**
     * Late / absence report (HR3b)
     *
     * `branch_id`, `month`: per employee the lates (and minutes), early leaves, half days,
     * absences and unmarked days, with the days behind them; employees with nothing to report
     * are left out.
     */
    public function lateAbsence(Request $request, AttendanceSummary $summary): JsonResponse
    {
        $data = $request->validate(['branch_id' => ['required', 'uuid'], 'month' => ['required', 'date_format:Y-m']]);
        $this->assertBranch($request, $data['branch_id']);

        return ApiResponse::success($summary->lateAbsence($this->tenant->requireOrganization(), $data['branch_id'], $data['month']));
    }

    /**
     * Month summary
     *
     * `branch_id`, `month` (YYYY-MM): per employee the days present, late, half day, absent, on
     * paid / unpaid leave, holidays, weekly off, unmarked; worked and approved overtime hours.
     */
    public function summary(Request $request, AttendanceSummary $summary): JsonResponse
    {
        $data = $request->validate(['branch_id' => ['required', 'uuid'], 'month' => ['required', 'date_format:Y-m']]);
        $this->assertBranch($request, $data['branch_id']);

        return ApiResponse::success($summary->forMonth($this->tenant->requireOrganization(), $data['branch_id'], $data['month']));
    }

    /**
     * Attendance month sheet (report)
     *
     * `branch_id`, `month`: employees × days with status letters (see `legend`).
     */
    public function monthSheet(Request $request, AttendanceSummary $summary): JsonResponse
    {
        $data = $request->validate(['branch_id' => ['required', 'uuid'], 'month' => ['required', 'date_format:Y-m']]);
        $this->assertBranch($request, $data['branch_id']);

        return ApiResponse::success($summary->grid($this->tenant->requireOrganization(), $data['branch_id'], $data['month']));
    }

    private function assertBranch(Request $request, string $branchId): void
    {
        /** @var TenantUser $user */
        $user = $request->user();
        if (! $this->branches->isActiveBranchOf($branchId, $this->tenant->requireOrganization()) || ! $user->canAccessBranch($branchId)) {
            throw ValidationException::withMessages(['branch_id' => ['The selected branch does not exist.']]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function presentDay(AttendanceDay $day): array
    {
        return [
            'id' => $day->id,
            'employee_id' => $day->employee_id,
            'branch_id' => $day->branch_id,
            'date' => $day->date->toDateString(),
            'status' => $day->status,
            'shift_id' => $day->shift_id,
            'clock_in_at' => $day->clock_in_at?->toIso8601String(),
            'clock_out_at' => $day->clock_out_at?->toIso8601String(),
            'worked_minutes' => $day->worked_minutes,
            'late_minutes' => (int) $day->late_minutes,
            'early_minutes' => (int) $day->early_minutes,
            'suggested_overtime_minutes' => (int) $day->suggested_overtime_minutes,
            'overtime_minutes' => (int) $day->overtime_minutes,
            'source' => $day->source,
        ];
    }
}
