<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Application\Actions\ManageRoster;
use App\Modules\Hr\Application\Actions\ManageShifts;
use App\Modules\Hr\Application\Queries\DutyRoster;
use App\Modules\Hr\Infrastructure\Documents\RosterDocument;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\Shift;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * HR3a duty roster: shifts (read with hr.view or attendance.view, changed with hr.manage), the
 * branch roster grid (attendance.view; written with attendance.manage), copying a week forward,
 * the printed roster, and the signed-in user's own roster (their linked employee).
 */
class RosterController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
        private readonly OrganizationDate $date,
    ) {}

    /**
     * Shifts
     *
     * `branch_id` (that branch's shifts plus every branch's), `active` (1 = only switched-on ones).
     */
    public function shifts(Request $request): JsonResponse
    {
        $user = $this->user($request);
        if (! $request->user()->can('hr.view') && ! $request->user()->can('attendance.view')) {
            throw new AuthorizationException('This action is unauthorized.');
        }
        $data = $request->validate(['branch_id' => ['sometimes', 'uuid'], 'active' => ['sometimes', 'boolean']]);

        return ApiResponse::success(Shift::query()
            ->when($data['branch_id'] ?? null, fn ($q, string $b) => $q->where(fn ($w) => $w->whereNull('branch_id')->orWhere('branch_id', $b)))
            ->when($request->boolean('active'), fn ($q) => $q->where('is_active', true))
            ->orderBy('starts_at')->orderBy('name')->get()
            ->filter(fn (Shift $s) => $s->branch_id === null || $user->canAccessBranch($s->branch_id))
            ->map(fn (Shift $s) => DutyRoster::presentShift($s))->values()->all());
    }

    public function storeShift(Request $request, ManageShifts $shifts): JsonResponse
    {
        return ApiResponse::created(DutyRoster::presentShift($shifts->save($this->user($request), $request->validate($this->shiftRules()))));
    }

    public function updateShift(Request $request, Shift $shift, ManageShifts $shifts): JsonResponse
    {
        $this->assertShiftVisible($request, $shift);

        return ApiResponse::success(DutyRoster::presentShift($shifts->save($this->user($request), $request->validate($this->shiftRules()), $shift)));
    }

    public function destroyShift(Request $request, Shift $shift, ManageShifts $shifts): JsonResponse
    {
        $this->assertShiftVisible($request, $shift);
        $shifts->delete($shift);

        return ApiResponse::noContent();
    }

    /**
     * Duty roster
     *
     * `branch_id`, `from`, `to` (at most 42 days): employees × days with each cell's shift / off,
     * the calendar (holidays, weekly off), the shifts and the HR-settings defaults for empty days.
     */
    public function index(Request $request, DutyRoster $roster): JsonResponse
    {
        [$branchId, $from, $to] = $this->range($request);

        return ApiResponse::success($roster->grid($this->tenant->requireOrganization(), $branchId, $from, $to));
    }

    /**
     * Save roster cells
     *
     * `{branch_id, cells: [{employee_id, date, kind: shift|off|null, shift_id?, note?}]}` (up to 500;
     * kind null clears the cell). Returns the grid of the days sent, `meta.changed`.
     */
    public function save(Request $request, ManageRoster $manage, DutyRoster $roster): JsonResponse
    {
        $data = $request->validate([
            'branch_id' => ['required', 'uuid'],
            'cells' => ['required', 'array', 'min:1', 'max:500'],
            'cells.*.employee_id' => ['required', 'uuid'],
            'cells.*.date' => ['required', 'date_format:Y-m-d'],
            'cells.*.kind' => ['present', 'nullable', Rule::in(['shift', 'off'])],
            'cells.*.shift_id' => ['nullable', 'uuid', 'required_if:cells.*.kind,shift'],
            'cells.*.note' => ['sometimes', 'nullable', 'string', 'max:255'],
        ]);
        $dates = array_column($data['cells'], 'date');
        if (CarbonImmutable::parse(min($dates))->diffInDays(CarbonImmutable::parse(max($dates))) >= DutyRoster::MAX_DAYS) {
            throw ValidationException::withMessages(['cells' => ['Save at most '.DutyRoster::MAX_DAYS.' days at a time.']]);
        }
        $changed = $manage->save($this->user($request), $data['branch_id'], $data['cells']);

        return ApiResponse::success($roster->grid($this->tenant->requireOrganization(), $data['branch_id'], min($dates), max($dates)), meta: ['changed' => $changed]);
    }

    /**
     * Copy roster days forward
     *
     * `{branch_id, source_from, source_to (≤ 14 days), target_from, target_to (≤ 62 days, after the
     * source), overwrite?}`: repeats the pattern. Returns `{created, updated, skipped}`.
     */
    public function copy(Request $request, ManageRoster $manage): JsonResponse
    {
        $data = $request->validate([
            'branch_id' => ['required', 'uuid'],
            'source_from' => ['required', 'date_format:Y-m-d'],
            'source_to' => ['required', 'date_format:Y-m-d', 'after_or_equal:source_from'],
            'target_from' => ['required', 'date_format:Y-m-d'],
            'target_to' => ['required', 'date_format:Y-m-d', 'after_or_equal:target_from'],
            'overwrite' => ['sometimes', 'boolean'],
        ]);

        return ApiResponse::success($manage->copy($this->user($request), $data['branch_id'], $data['source_from'], $data['source_to'],
            $data['target_from'], $data['target_to'], (bool) ($data['overwrite'] ?? false)));
    }

    /**
     * Printed duty roster (PDF)
     *
     * Same parameters as the roster.
     */
    public function print(Request $request, DutyRoster $roster, RosterDocument $document): Response
    {
        [$branchId, $from, $to] = $this->range($request);
        $organizationId = $this->tenant->requireOrganization();
        $grid = $roster->grid($organizationId, $branchId, $from, $to);

        return response($document->render($organizationId, $grid), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'inline; filename="'.RosterDocument::filename($grid).'"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    /**
     * My roster
     *
     * The signed-in user's linked employee: `from` (default today), `to` (default 13 days later; at
     * most 42 days).
     */
    public function mine(Request $request, DutyRoster $roster): JsonResponse
    {
        $data = $request->validate(['from' => ['sometimes', 'date_format:Y-m-d'], 'to' => ['sometimes', 'date_format:Y-m-d', 'after_or_equal:from']]);
        $employee = Employee::query()->where('user_id', (string) $this->user($request)->getAuthIdentifier())->first();
        if ($employee === null) {
            throw new BusinessRuleViolation('NOT_LINKED_EMPLOYEE', 'Your account is not linked to an employee.');
        }
        $from = $data['from'] ?? $this->date->today();
        $to = $data['to'] ?? CarbonImmutable::parse($from)->addDays(13)->toDateString();
        $this->assertSpan($from, $to);

        return ApiResponse::success($roster->forEmployee($employee, $from, $to));
    }

    /**
     * @return array{0: string, 1: string, 2: string} branch, from, to
     */
    private function range(Request $request): array
    {
        $data = $request->validate([
            'branch_id' => ['required', 'uuid'],
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);
        if (! $this->branches->isActiveBranchOf($data['branch_id'], $this->tenant->requireOrganization()) || ! $this->user($request)->canAccessBranch($data['branch_id'])) {
            throw ValidationException::withMessages(['branch_id' => ['The selected branch does not exist.']]);
        }
        $this->assertSpan($data['from'], $data['to']);

        return [$data['branch_id'], $data['from'], $data['to']];
    }

    private function assertSpan(string $from, string $to): void
    {
        if (CarbonImmutable::parse($from)->diffInDays(CarbonImmutable::parse($to)) >= DutyRoster::MAX_DAYS) {
            throw ValidationException::withMessages(['to' => ['Show at most '.DutyRoster::MAX_DAYS.' days at a time.']]);
        }
    }

    private function assertShiftVisible(Request $request, Shift $shift): void
    {
        if ($shift->branch_id !== null && ! $this->user($request)->canAccessBranch($shift->branch_id)) {
            throw new NotFoundHttpException;
        }
    }

    /**
     * @return array<string, list<mixed>>
     */
    private function shiftRules(): array
    {
        return [
            'name' => ['required', 'string', 'max:60'],
            'code' => ['required', 'string', 'max:10', 'regex:/^[A-Za-z0-9-]+$/'],
            'starts_at' => ['required', 'date_format:H:i'],
            'ends_at' => ['required', 'date_format:H:i'],
            'break_minutes' => ['sometimes', 'integer', 'between:0,719'],
            'color' => ['sometimes', 'nullable', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'branch_id' => ['sometimes', 'nullable', 'uuid'],
            'is_active' => ['sometimes', 'boolean'],
        ];
    }

    private function user(Request $request): TenantUser
    {
        /** @var TenantUser $user */
        $user = $request->user();

        return $user;
    }
}
