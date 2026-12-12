<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Application\Actions\LeaveCompany;
use App\Modules\Hr\Application\Actions\SaveEmployee;
use App\Modules\Hr\Application\Services\LeaveBalances;
use App\Modules\Hr\Domain\SensitiveNumbers;
use App\Modules\Hr\Infrastructure\Models\Department;
use App\Modules\Hr\Infrastructure\Models\Designation;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\SalaryStructure;
use App\Modules\Hr\Presentation\Http\Exports\EmployeesExport;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * HR1 employees: list (branch-scoped; NID / bank account / wallet masked), profile (the numbers
 * in full only with `hr.manage`), create / edit, leaving the company, leave balances.
 */
class EmployeeController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
        private readonly UserDirectory $users,
        private readonly OrganizationDate $today,
    ) {}

    /**
     * Employees
     *
     * Filters: `branch_id`, `department_id`, `designation_id`, `status`; `search` matches name,
     * code or phone. Sort: name (default), code, joined_on, created_at. `?export=xlsx|pdf|csv`.
     * hr.view, or (HR2) payroll.manage to pick employees for salaries and advances (numbers masked).
     */
    public function index(Request $request, ListExporter $exports): Response
    {
        if (! $request->user()->can('hr.view') && ! $request->user()->can('payroll.manage')) {
            throw new AuthorizationException('This action is unauthorized.');
        }
        $request->validate([
            'branch_id' => ['sometimes', 'uuid'],
            'department_id' => ['sometimes', 'uuid'],
            'designation_id' => ['sometimes', 'uuid'],
            'status' => ['sometimes', Rule::in(Employee::STATUSES)],
        ]);
        /** @var TenantUser $user */
        $user = $request->user();
        $accessible = $user->accessibleBranchIds();

        $query = Employee::query()
            ->when($accessible !== null, fn (Builder $q) => $q->whereIn('branch_id', $accessible))
            ->when($request->query('branch_id'), fn (Builder $q, string $v) => $q->where('branch_id', $v))
            ->when($request->query('department_id'), fn (Builder $q, string $v) => $q->where('department_id', $v))
            ->when($request->query('designation_id'), fn (Builder $q, string $v) => $q->where('designation_id', $v))
            ->when($request->query('status'), fn (Builder $q, string $v) => $q->where('status', $v));
        $listed = ListQuery::apply($query, $request, sortable: ['name', 'code', 'joined_on', 'created_at'], searchable: ['name', 'code', 'phone'], defaultSort: 'name');

        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, app(EmployeesExport::class), RowSource::fromQuery($listed, fn (Collection $rows) => $rows->map($this->presenter($rows, false))));
        }
        $page = $listed->paginate(ListQuery::perPage($request));
        $present = $this->presenter(collect($page->items()), false);

        return ApiResponse::paginated($page, fn (Employee $e) => new JsonResource($present($e)));
    }

    public function show(Request $request, Employee $employee): JsonResponse
    {
        $this->assertVisible($request, $employee);

        return ApiResponse::success(($this->presenter(collect([$employee]), true, $request->user()->can('hr.manage')))($employee));
    }

    public function store(Request $request, SaveEmployee $save): JsonResponse
    {
        $employee = $save($request->user(), null, $this->validated($request, null));

        return ApiResponse::created(($this->presenter(collect([$employee]), true, true))($employee));
    }

    public function update(Request $request, Employee $employee, SaveEmployee $save): JsonResponse
    {
        $this->assertVisible($request, $employee);
        $employee = $save($request->user(), $employee, $this->validated($request, $employee));

        return ApiResponse::success(($this->presenter(collect([$employee]), true, true))($employee));
    }

    /**
     * Leave the company
     *
     * `{left_on, status: resigned|terminated, reason}`.
     */
    public function leaveCompany(Request $request, Employee $employee, LeaveCompany $leave): JsonResponse
    {
        $this->assertVisible($request, $employee);
        $data = $request->validate([
            'left_on' => ['required', 'date_format:Y-m-d'],
            'status' => ['required', Rule::in(['resigned', 'terminated'])],
            'reason' => ['required', 'string', 'max:255'],
        ]);
        $employee = $leave($employee, $data['left_on'], $data['status'], trim($data['reason']));

        return ApiResponse::success(($this->presenter(collect([$employee]), true, true))($employee));
    }

    /**
     * Leave balances
     *
     * `?year=` (default this year): per leave type entitled, carried forward, taken, pending,
     * remaining (NULL = no limit). The employee themselves (`leave.request`), or `hr.view` /
     * `leave.approve` for employees of accessible branches.
     */
    public function leaveBalances(Request $request, Employee $employee, LeaveBalances $balances, OrganizationDate $today): JsonResponse
    {
        $data = $request->validate(['year' => ['sometimes', 'integer', 'between:2000,2100']]);
        $user = $request->user();
        $own = $employee->user_id !== null && $employee->user_id === (string) $user->getAuthIdentifier();
        if (! $own) {
            $this->assertVisible($request, $employee);
            if (! $user->can('hr.view') && ! $user->can('leave.approve')) {
                throw new AuthorizationException('This action is unauthorized.');
            }
        }
        $year = (int) ($data['year'] ?? substr($today->today(), 0, 4));

        return ApiResponse::success([
            'employee_id' => $employee->id,
            'year' => $year,
            'balances' => $balances->forEmployees($this->tenant->requireOrganization(), collect([$employee]), $year)[$employee->id] ?? [],
        ]);
    }

    private function assertVisible(Request $request, Employee $employee): void
    {
        /** @var TenantUser $user */
        $user = $request->user();
        if (! $user->canAccessBranch($employee->branch_id)) {
            throw new NotFoundHttpException;
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request, ?Employee $employee): array
    {
        $required = $employee === null ? 'required' : 'sometimes';
        foreach (['phone', 'emergency_contact_phone'] as $key) {
            if (is_string($request->input($key)) && trim($request->input($key)) !== '') {
                $request->merge([$key => preg_replace('/[\s()\-]/', '', $request->input($key))]);
            }
        }
        if (is_string($wallet = $request->input('mobile_wallet')) && trim($wallet) !== '') {
            $request->merge(['mobile_wallet' => BangladeshMobile::normalize($wallet) ?? $wallet]);
        }
        $phone = ['string', 'max:20', 'regex:/^\+?[0-9]{5,20}$/'];

        $data = $request->validate([
            'branch_id' => [$required, 'uuid'],
            'user_id' => ['sometimes', 'nullable', 'uuid'],
            'name' => [$required, 'string', 'max:150'],
            'name_bn' => ['sometimes', 'nullable', 'string', 'max:150'],
            'phone' => [$required, ...$phone],
            'email' => ['sometimes', 'nullable', 'email', 'max:150'],
            'nid' => ['sometimes', 'nullable', 'string', 'regex:/^[0-9]{10,17}$/'],
            'date_of_birth' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'before:today'],
            'gender' => ['sometimes', 'nullable', Rule::in(Employee::GENDERS)],
            'address' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'emergency_contact_name' => ['sometimes', 'nullable', 'string', 'max:150'],
            'emergency_contact_phone' => ['sometimes', 'nullable', ...$phone],
            'department_id' => ['sometimes', 'nullable', 'uuid'],
            'designation_id' => ['sometimes', 'nullable', 'uuid'],
            'employment_type' => [$required, Rule::in(Employee::EMPLOYMENT_TYPES)],
            'joined_on' => [$required, 'date_format:Y-m-d'],
            'confirmed_on' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'status' => ['sometimes', Rule::in(['active', 'on_leave'])],
            'payment_method' => ['sometimes', Rule::in(Employee::PAYMENT_METHODS)],
            'bank_name' => ['sometimes', 'nullable', 'string', 'max:100'],
            'bank_account' => ['sometimes', 'nullable', 'string', 'regex:/^[0-9A-Za-z\-]{4,40}$/'],
            'mobile_wallet' => ['sometimes', 'nullable', 'regex:'.BangladeshMobile::PATTERN],
            // HR3c: percent of net till sales paid as commission (payroll.manage, PayrollSettings aside).
            'commission_percent' => ['sometimes', 'nullable', 'regex:/^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);
        if (array_key_exists('commission_percent', $data) && ! $request->user()?->can('payroll.manage')) {
            unset($data['commission_percent']);
        }
        if ($employee !== null && ! $employee->isEmployed() && isset($data['status'])) {
            unset($data['status']);
        }
        $joined = $data['joined_on'] ?? $employee?->joined_on?->toDateString();
        if (filled($data['confirmed_on'] ?? null) && $joined !== null && $data['confirmed_on'] < $joined) {
            throw ValidationException::withMessages(['confirmed_on' => ['The confirmation date cannot be before the joining date.']]);
        }

        return array_map(fn ($v) => is_string($v) ? (trim($v) === '' ? null : trim($v)) : $v, $data);
    }

    /**
     * @param  Collection<int, Employee>  $employees
     * @return callable(Employee): array<string, mixed>
     */
    private function presenter(Collection $employees, bool $detail, bool $full = false): callable
    {
        $org = $this->tenant->requireOrganization();
        $branches = collect($this->branches->summaries($org, $employees->pluck('branch_id')->unique()->values()->all()))->keyBy('id');
        $departments = Department::query()->whereKey($employees->pluck('department_id')->filter()->unique()->values())->pluck('name', 'id');
        $designations = Designation::query()->whereKey($employees->pluck('designation_id')->filter()->unique()->values())->pluck('name', 'id');
        $users = $this->users->names($org, $employees->pluck('user_id')->filter()->unique()->values()->all());
        $ref = fn (?string $id, $names) => $id === null ? null : ['id' => $id, 'name' => $names[$id] ?? null];
        // HR2: the gross salary in force today, only for payroll.view.
        $salaries = request()->user()?->can('payroll.view')
            ? array_map(fn (SalaryStructure $s) => $s->gross(), SalaryStructure::inForce($employees->pluck('id')->all(), $this->today->today()))
            : null;

        return function (Employee $e) use ($detail, $full, $branches, $departments, $designations, $users, $ref, $salaries) {
            $row = [
                'id' => $e->id,
                'code' => $e->code,
                'name' => $e->name,
                'name_bn' => $e->name_bn,
                'branch' => $ref($e->branch_id, $branches->map(fn ($b) => $b['name'])),
                'department' => $ref($e->department_id, $departments),
                'designation' => $ref($e->designation_id, $designations),
                'user' => $ref($e->user_id, $users),
                'phone' => $e->phone,
                'email' => $e->email,
                'employment_type' => $e->employment_type,
                'joined_on' => $e->joined_on->toDateString(),
                'status' => $e->status,
                'payment_method' => $e->payment_method,
                'nid' => $full ? $e->nid : SensitiveNumbers::lastFour($e->nid),
                'bank_account' => $full ? $e->bank_account : SensitiveNumbers::lastFour($e->bank_account),
                'mobile_wallet' => $full ? $e->mobile_wallet : SensitiveNumbers::phone($e->mobile_wallet),
            ];
            if ($salaries !== null) {
                $row['gross_salary'] = $salaries[$e->id] ?? null;
                // HR3c: the commission percent, pay data like the salary.
                $row['commission_percent'] = $e->commission_percent === null ? null : Decimal::round((string) $e->commission_percent, 2);
            }
            if (! $detail) {
                return $row;
            }

            return $row + [
                'numbers_masked' => ! $full,
                'date_of_birth' => $e->date_of_birth?->toDateString(),
                'gender' => $e->gender,
                'address' => $e->address,
                'emergency_contact' => ['name' => $e->emergency_contact_name, 'phone' => $e->emergency_contact_phone],
                'confirmed_on' => $e->confirmed_on?->toDateString(),
                'left_on' => $e->left_on?->toDateString(),
                'leaving_reason' => $e->leaving_reason,
                'bank_name' => $e->bank_name,
                'notes' => $e->notes,
                'created_at' => $e->created_at->toIso8601String(),
            ];
        };
    }
}
