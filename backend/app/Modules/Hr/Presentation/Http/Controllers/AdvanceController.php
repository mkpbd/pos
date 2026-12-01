<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Hr\Application\Actions\ManageAdvances;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\EmployeeAdvance;
use App\Modules\Hr\Presentation\Http\Support\PayrollPresenter;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * HR2 §5: employee advances and loans — list, give (payroll.manage + payroll.pay), detail with
 * the recoveries per run, cancel (nothing recovered yet). Scoped to the employees of the user's branches.
 */
class AdvanceController
{
    public function __construct(private readonly PayrollPresenter $presenter) {}

    /**
     * Advances and loans
     *
     * Filters: `employee_id`, `status` (open|settled|cancelled), `kind` (advance|loan). Newest first.
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'employee_id' => ['sometimes', 'uuid'],
            'status' => ['sometimes', Rule::in(EmployeeAdvance::STATUSES)],
            'kind' => ['sometimes', Rule::in(EmployeeAdvance::KINDS)],
        ]);
        /** @var TenantUser $user */
        $user = $request->user();
        $accessible = $user->accessibleBranchIds();
        $query = EmployeeAdvance::query()
            ->when($accessible !== null, fn (Builder $q) => $q->whereIn('employee_id', Employee::query()->whereIn('branch_id', $accessible)->select('id')))
            ->when($request->query('employee_id'), fn (Builder $q, string $v) => $q->where('employee_id', $v))
            ->when($request->query('status'), fn (Builder $q, string $v) => $q->where('status', $v))
            ->when($request->query('kind'), fn (Builder $q, string $v) => $q->where('kind', $v))
            ->orderByDesc('given_on')->orderByDesc('number');
        $page = $query->paginate(ListQuery::perPage($request));
        $present = $this->presenter->advances((string) $user->organizationId(), collect($page->items()));

        return ApiResponse::paginated($page, fn (EmployeeAdvance $a) => new JsonResource($present($a)));
    }

    /**
     * Give an advance or loan
     *
     * `{employee_id, kind: advance|loan, amount, given_on, method: cash|bank|mobile, reference?, installment_amount,
     * start_period: YYYY-MM, reason?}`. Idempotency-Key required.
     */
    public function store(Request $request, ManageAdvances $advances, OrganizationDate $today): JsonResponse
    {
        $data = $request->validate([
            'employee_id' => ['required', 'uuid'],
            'kind' => ['required', Rule::in(EmployeeAdvance::KINDS)],
            'amount' => ['required', 'decimal:0,2', 'gt:0', 'max:999999999999'],
            'given_on' => ['required', 'date_format:Y-m-d', 'before_or_equal:'.$today->today()],
            'method' => ['required', Rule::in(Employee::PAYMENT_METHODS)],
            'reference' => ['nullable', 'string', 'max:100'],
            'installment_amount' => ['required', 'decimal:0,2', 'gt:0', 'max:999999999999'],
            'start_period' => ['required', 'date_format:Y-m'],
            'reason' => ['nullable', 'string', 'max:1000'],
        ]);
        $employee = Employee::query()->whereKey($data['employee_id'])->first();
        if ($employee === null || ! $request->user()->canAccessBranch($employee->branch_id)) {
            throw ValidationException::withMessages(['employee_id' => ['The selected employee does not exist.']]);
        }
        $advance = $advances->give($request->user(), $employee, $data);

        return ApiResponse::created($this->detail($advance));
    }

    public function show(Request $request, EmployeeAdvance $advance): JsonResponse
    {
        $this->assertVisible($request, $advance);

        return ApiResponse::success($this->detail($advance));
    }

    /**
     * Cancel an advance
     *
     * `{reason?}`; only while nothing is recovered (422 ADVANCE_NOT_CANCELLABLE). Posts the reverse journal.
     */
    public function cancel(Request $request, EmployeeAdvance $advance, ManageAdvances $advances): JsonResponse
    {
        $this->assertVisible($request, $advance);
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:255']]);

        return ApiResponse::success($this->detail($advances->cancel($request->user(), $advance, $data['reason'] ?? null)));
    }

    private function assertVisible(Request $request, EmployeeAdvance $advance): void
    {
        $branchId = Employee::query()->whereKey($advance->employee_id)->value('branch_id');
        if ($branchId === null || ! $request->user()->canAccessBranch($branchId)) {
            throw new NotFoundHttpException;
        }
    }

    /**
     * The advance with its recoveries per run.
     *
     * @return array<string, mixed>
     */
    private function detail(EmployeeAdvance $advance): array
    {
        $row = ($this->presenter->advances($advance->organization_id, collect([$advance])))($advance);
        $row['recoveries'] = DB::table('advance_recoveries as a')->join('payroll_runs as r', 'r.id', '=', 'a.payroll_run_id')
            ->where('a.employee_advance_id', $advance->id)->orderBy('r.period')->orderBy('a.created_at')
            ->get(['a.id', 'a.amount', 'a.reversed_at', 'a.created_at', 'r.id as run_id', 'r.number', 'r.period', 'r.status'])
            ->map(fn ($r) => [
                'id' => $r->id,
                'run' => ['id' => $r->run_id, 'number' => $r->number, 'period' => $r->period, 'status' => $r->status],
                'amount' => (string) $r->amount,
                'reversed' => $r->reversed_at !== null,
                'created_at' => CarbonImmutable::parse($r->created_at)->toIso8601String(),
            ])->all();

        return $row;
    }
}
