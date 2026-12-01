<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Hr\Application\Actions\SaveSalaryStructure;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\SalaryStructure;
use App\Modules\Hr\Presentation\Http\Support\PayrollPresenter;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * HR2 §2: an employee's salary structures — the one in force today, the history (newest first,
 * upcoming ones included) and a new structure from a date.
 */
class SalaryController
{
    public function __construct(private readonly PayrollPresenter $presenter) {}

    /**
     * Salary of an employee
     *
     * `{employee_id, current, history, locked_through}` — `locked_through`: the last day of the latest
     * approved salary month (a new structure must start after it), or NULL.
     */
    public function show(Request $request, Employee $employee, OrganizationDate $today): JsonResponse
    {
        $this->presenter->assertVisible($request->user(), $employee->branch_id);

        return ApiResponse::success($this->payload($employee, $today->today()));
    }

    /**
     * New salary from a date
     *
     * `{effective_from, basic, house_rent?, medical?, conveyance?, other_allowance?, tds_monthly?, pf_enabled?, notes?}`.
     * The same date again replaces that structure. 422 PAYROLL_LOCKED_MONTH.
     */
    public function store(Request $request, Employee $employee, SaveSalaryStructure $save, OrganizationDate $today): JsonResponse
    {
        $this->presenter->assertVisible($request->user(), $employee->branch_id);
        $money = ['nullable', 'decimal:0,2', 'min:0', 'max:999999999999'];
        $data = $request->validate([
            'effective_from' => ['required', 'date_format:Y-m-d'],
            'basic' => ['required', 'decimal:0,2', 'min:0', 'max:999999999999'],
            'house_rent' => $money,
            'medical' => $money,
            'conveyance' => $money,
            'other_allowance' => $money,
            'tds_monthly' => $money,
            'pf_enabled' => ['sometimes', 'boolean'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);
        $data['pf_enabled'] = filter_var($data['pf_enabled'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $save($request->user(), $employee, $data);

        return ApiResponse::created($this->payload($employee, $today->today()));
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(Employee $employee, string $today): array
    {
        $history = SalaryStructure::query()->where('employee_id', $employee->id)->orderByDesc('effective_from')->get();
        $present = $this->presenter->structures($employee->organization_id, $history);
        $current = $history->first(fn (SalaryStructure $s) => $s->effective_from->toDateString() <= $today);
        $locked = DB::table('payroll_lines as l')->join('payroll_runs as r', 'r.id', '=', 'l.payroll_run_id')
            ->where('l.employee_id', $employee->id)->where('r.kind', 'salary')->whereIn('r.status', ['approved', 'paid'])->max('r.period');

        return [
            'employee_id' => $employee->id,
            'current' => $current === null ? null : $present($current),
            'history' => $history->map($present)->values()->all(),
            'locked_through' => $locked === null ? null : CarbonImmutable::createFromFormat('!Y-m', (string) $locked)->endOfMonth()->toDateString(),
        ];
    }
}
