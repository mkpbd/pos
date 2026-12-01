<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Application\Actions\ClockAttendance;
use App\Modules\Hr\Application\Actions\SaveAttendanceSheet;
use App\Modules\Hr\Application\Queries\AttendanceSheet;
use App\Modules\Hr\Application\Queries\AttendanceSummary;
use App\Modules\Hr\Infrastructure\Models\AttendanceDay;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Attendance: the daily sheet of a branch, saving it, clock in / out, the month summary and the
 * month sheet (employees × days), and the signed-in user's own clock status.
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
     * default: leave / holiday / weekly_off; NULL = unmarked), clock times, worked minutes,
     * suggested and approved overtime.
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
     * Not for future dates; past days may be corrected. Returns the sheet and `meta.changed`.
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
     * The signed-in user's linked employee (NULL when not linked) and today's attendance row.
     */
    public function me(Request $request, OrganizationDate $today): JsonResponse
    {
        $employee = Employee::query()->where('user_id', (string) $request->user()->getAuthIdentifier())->first();
        $date = $today->today();
        $day = $employee === null ? null : AttendanceDay::query()->where('employee_id', $employee->id)->where('date', $date)->first();

        return ApiResponse::success([
            'employee' => $employee === null ? null : ['id' => $employee->id, 'code' => $employee->code, 'name' => $employee->name, 'branch_id' => $employee->branch_id, 'status' => $employee->status],
            'date' => $date,
            'today' => $day === null ? null : $this->presentDay($day),
        ]);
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
            'clock_in_at' => $day->clock_in_at?->toIso8601String(),
            'clock_out_at' => $day->clock_out_at?->toIso8601String(),
            'worked_minutes' => $day->worked_minutes,
            'suggested_overtime_minutes' => (int) $day->suggested_overtime_minutes,
            'overtime_minutes' => (int) $day->overtime_minutes,
            'source' => $day->source,
        ];
    }
}
