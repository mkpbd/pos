<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Hr\Application\Actions\DecideLeave;
use App\Modules\Hr\Application\Actions\RequestLeave;
use App\Modules\Hr\Application\Services\LeaveBalances;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\LeaveRequest;
use App\Modules\Hr\Infrastructure\Models\LeaveType;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Closure;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;

/**
 * Leave requests: list (`leave.approve` / `hr.view`: employees of accessible branches; otherwise
 * the caller's own), request, approve / reject / cancel; the yearly leave register.
 */
class LeaveRequestController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly UserDirectory $users,
    ) {}

    /**
     * Leave requests
     *
     * Filters: `employee_id`, `status`, `leave_type_id`, `from` / `to` (requests overlapping the
     * range), `branch_id`. Sort: -starts_on (default), starts_on, created_at.
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'employee_id' => ['sometimes', 'uuid'],
            'status' => ['sometimes', Rule::in(LeaveRequest::STATUSES)],
            'leave_type_id' => ['sometimes', 'uuid'],
            'branch_id' => ['sometimes', 'uuid'],
            'from' => ['sometimes', 'date_format:Y-m-d'],
            'to' => ['sometimes', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);
        $user = $request->user();
        $manager = $user->can('leave.approve') || $user->can('hr.view');
        if (! $manager && ! $user->can('leave.request')) {
            throw new AuthorizationException('This action is unauthorized.');
        }
        $accessible = $user->accessibleBranchIds();
        $employees = Employee::query()->select('id')
            ->when(! $manager, fn (Builder $q) => $q->where('user_id', (string) $user->getAuthIdentifier()))
            ->when($manager && $accessible !== null, fn (Builder $q) => $q->whereIn('branch_id', $accessible))
            ->when($request->query('branch_id'), fn (Builder $q, string $v) => $q->where('branch_id', $v));

        $query = LeaveRequest::query()->whereIn('employee_id', $employees)
            ->when($request->query('employee_id'), fn (Builder $q, string $v) => $q->where('employee_id', $v))
            ->when($request->query('status'), fn (Builder $q, string $v) => $q->where('status', $v))
            ->when($request->query('leave_type_id'), fn (Builder $q, string $v) => $q->where('leave_type_id', $v))
            ->when($request->query('from'), fn (Builder $q, string $v) => $q->where('ends_on', '>=', $v))
            ->when($request->query('to'), fn (Builder $q, string $v) => $q->where('starts_on', '<=', $v));
        $page = ListQuery::paginate($query, $request, sortable: ['starts_on', 'created_at'], defaultSort: '-starts_on');
        $present = $this->presenter(collect($page->items()), $request);

        return ApiResponse::paginated($page, fn (LeaveRequest $r) => new JsonResource($present($r)));
    }

    /**
     * Request leave
     *
     * `{employee_id?, leave_type_id, starts_on, ends_on, half_day?, reason?}`. Without
     * `employee_id`: for the caller's own linked employee. 422 `LEAVE_OVERLAP`,
     * `LEAVE_BALANCE_EXCEEDED` (details.balance), `NO_WORKING_DAYS`.
     */
    public function store(Request $request, RequestLeave $requestLeave): JsonResponse
    {
        $data = $request->validate([
            'employee_id' => ['sometimes', 'nullable', 'uuid'],
            'leave_type_id' => ['required', 'uuid'],
            'starts_on' => ['required', 'date_format:Y-m-d'],
            'ends_on' => ['required', 'date_format:Y-m-d', 'after_or_equal:starts_on', function (string $attribute, mixed $value, Closure $fail) use ($request) {
                if (is_string($value) && is_string($request->input('starts_on')) && strtotime($value) - strtotime($request->input('starts_on')) > 366 * 86400) {
                    $fail('A leave request may cover at most a year.');
                }
            }],
            'half_day' => ['sometimes', 'boolean'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ]);
        $leave = $requestLeave($request->user(), $data);

        return ApiResponse::created(($this->presenter(collect([$leave]), $request))($leave));
    }

    public function approve(Request $request, LeaveRequest $leaveRequest, DecideLeave $decide): JsonResponse
    {
        $leave = $decide->approve($request->user(), $leaveRequest, $this->note($request));

        return ApiResponse::success(($this->presenter(collect([$leave]), $request))($leave));
    }

    public function reject(Request $request, LeaveRequest $leaveRequest, DecideLeave $decide): JsonResponse
    {
        $leave = $decide->reject($request->user(), $leaveRequest, $this->note($request));

        return ApiResponse::success(($this->presenter(collect([$leave]), $request))($leave));
    }

    /**
     * Cancel a request
     *
     * The employee themselves or `leave.approve`. An approved request's leave days are removed
     * (the employee: only the days after today).
     */
    public function cancel(Request $request, LeaveRequest $leaveRequest, DecideLeave $decide): JsonResponse
    {
        $leave = $decide->cancel($request->user(), $leaveRequest, $this->note($request));

        return ApiResponse::success(($this->presenter(collect([$leave]), $request))($leave));
    }

    /**
     * Leave register (report)
     *
     * `year` (default this year), `branch_id`: per employee per leave type entitled, carried
     * forward, taken, pending, remaining.
     */
    public function register(Request $request, LeaveBalances $balances, OrganizationDate $today): JsonResponse
    {
        $data = $request->validate(['year' => ['sometimes', 'integer', 'between:2000,2100'], 'branch_id' => ['sometimes', 'uuid']]);
        $accessible = $request->user()->accessibleBranchIds();
        $year = (int) ($data['year'] ?? substr($today->today(), 0, 4));
        $employees = Employee::query()
            ->when($accessible !== null, fn (Builder $q) => $q->whereIn('branch_id', $accessible))
            ->when($data['branch_id'] ?? null, fn (Builder $q, string $v) => $q->where('branch_id', $v))
            ->where('joined_on', '<=', "{$year}-12-31")
            ->where(fn (Builder $q) => $q->whereNull('left_on')->orWhere('left_on', '>=', "{$year}-01-01"))
            ->orderBy('name')->orderBy('code')->get();
        $all = $balances->forEmployees($this->tenant->requireOrganization(), $employees, $year);

        return ApiResponse::success([
            'year' => $year,
            'employees' => $employees->map(fn (Employee $e) => [
                'id' => $e->id, 'code' => $e->code, 'name' => $e->name, 'branch_id' => $e->branch_id, 'balances' => $all[$e->id] ?? [],
            ])->values()->all(),
        ]);
    }

    private function note(Request $request): ?string
    {
        return $request->validate(['note' => ['sometimes', 'nullable', 'string', 'max:255']])['note'] ?? null;
    }

    /**
     * @param  Collection<int, LeaveRequest>  $requests
     * @return callable(LeaveRequest): array<string, mixed>
     */
    private function presenter(Collection $requests, Request $request): callable
    {
        $org = $this->tenant->requireOrganization();
        $employees = Employee::query()->whereKey($requests->pluck('employee_id')->unique()->values())->get(['id', 'code', 'name', 'branch_id', 'user_id'])->keyBy('id');
        // HR-01: whether the caller may approve each request (not their own, unless Organization Admin).
        $actor = $request->user();
        $actorId = (string) $actor->getAuthIdentifier();
        $mayDecide = $actor->can('leave.approve');
        $ownAllowed = null;
        $canApprove = function (LeaveRequest $r, ?Employee $employee) use ($mayDecide, $actorId, $org, &$ownAllowed): bool {
            if (! $mayDecide || $r->status !== 'pending') {
                return false;
            }
            if ($employee === null || $employee->user_id !== $actorId) {
                return true;
            }

            return $ownAllowed ??= $this->users->isOrganizationAdmin($org, $actorId);
        };
        $types = LeaveType::query()->whereKey($requests->pluck('leave_type_id')->unique()->values())->get(['id', 'name', 'code', 'paid'])->keyBy('id');
        $users = $this->users->names($org, $requests->flatMap(fn (LeaveRequest $r) => [$r->requested_by, $r->decided_by])->filter()->unique()->values()->all());
        $user = fn (?string $id) => $id === null ? null : ['id' => $id, 'name' => $users[$id] ?? null];

        return function (LeaveRequest $r) use ($employees, $types, $user, $canApprove) {
            $employee = $employees[$r->employee_id] ?? null;
            $type = $types[$r->leave_type_id] ?? null;

            return [
                'id' => $r->id,
                'employee' => $employee === null ? null : ['id' => $employee->id, 'code' => $employee->code, 'name' => $employee->name, 'branch_id' => $employee->branch_id],
                'leave_type' => $type === null ? null : ['id' => $type->id, 'name' => $type->name, 'code' => $type->code, 'paid' => $type->paid],
                'starts_on' => $r->starts_on->toDateString(),
                'ends_on' => $r->ends_on->toDateString(),
                'half_day' => $r->half_day,
                'days' => $r->days,
                'reason' => $r->reason,
                'status' => $r->status,
                'requested_by' => $user($r->requested_by),
                'decided_by' => $user($r->decided_by),
                'decided_at' => $r->decided_at?->toIso8601String(),
                'decision_note' => $r->decision_note,
                'created_at' => $r->created_at->toIso8601String(),
                'can_approve' => $canApprove($r, $employee),
            ];
        };
    }
}
