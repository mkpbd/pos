<?php

namespace App\Modules\Hr\Presentation\Http\Support;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\EmployeeAdvance;
use App\Modules\Hr\Infrastructure\Models\PayrollLine;
use App\Modules\Hr\Infrastructure\Models\PayrollRun;
use App\Modules\Hr\Infrastructure\Models\SalaryStructure;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Support\Collection;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * HR2: the API shapes of salary structures, payroll runs / lines and advances.
 */
class PayrollPresenter
{
    public function __construct(
        private readonly BranchDirectory $branches,
        private readonly UserDirectory $users,
    ) {}

    /** A run of a branch the user cannot reach does not exist for them. */
    public function assertVisible(TenantUser $user, string $branchId): void
    {
        if (! $user->canAccessBranch($branchId)) {
            throw new NotFoundHttpException;
        }
    }

    /**
     * @param  Collection<int, PayrollRun>  $runs
     * @return callable(PayrollRun): array<string, mixed>
     */
    public function runs(Collection $runs): callable
    {
        $org = (string) $runs->first()?->organization_id;
        $branches = $runs->isEmpty() ? [] : collect($this->branches->summaries($org, $runs->pluck('branch_id')->unique()->values()->all()))->pluck('name', 'id')->all();
        $users = $runs->isEmpty() ? [] : $this->users->names($org, $runs->flatMap(fn (PayrollRun $r) => [$r->prepared_by, $r->approved_by, $r->cancelled_by])->filter()->unique()->values()->all());
        $counts = PayrollLine::query()->whereIn('payroll_run_id', $runs->pluck('id'))->groupBy('payroll_run_id')->selectRaw('payroll_run_id, COUNT(*) AS n')->pluck('n', 'payroll_run_id');
        $ref = fn (?string $id) => $id === null ? null : ['id' => $id, 'name' => $users[$id] ?? null];

        return fn (PayrollRun $run) => [
            'id' => $run->id,
            'number' => $run->number,
            'kind' => $run->kind,
            'period' => $run->period,
            'festival_name' => $run->festival_name,
            'bonus_percent' => $run->bonus_percent,
            'status' => $run->status,
            'branch' => ['id' => $run->branch_id, 'name' => $branches[$run->branch_id] ?? null],
            'employees' => (int) ($counts[$run->id] ?? 0),
            'totals' => [
                'gross' => $run->total_gross,
                'deductions' => $run->total_deductions,
                'net' => $run->total_net,
                'paid' => $run->total_paid,
                'owed' => Decimal::sub((string) $run->total_net, (string) $run->total_paid, 2),
            ],
            'prepared_by' => $ref($run->prepared_by),
            'approved_by' => $ref($run->approved_by),
            'approved_at' => $run->approved_at?->toIso8601String(),
            'cancelled_by' => $ref($run->cancelled_by),
            'cancelled_at' => $run->cancelled_at?->toIso8601String(),
            'notes' => $run->notes,
            'created_at' => $run->created_at->toIso8601String(),
        ];
    }

    /**
     * The run with its lines, totals of every column and totals by payment method.
     *
     * @return array<string, mixed>
     */
    public function run(PayrollRun $run): array
    {
        $lines = $run->lines()->orderBy('employee_name')->orderBy('employee_code')->get();
        $sum = fn (Collection $rows, string $key) => $rows->reduce(fn (string $s, PayrollLine $l) => Decimal::add($s, (string) $l->{$key}, 2), '0.00');
        $row = ($this->runs(collect([$run])))($run);
        foreach (['tds', 'pf_employee', 'pf_employer', 'advance_recovery', 'other_deductions', 'additions', 'overtime_pay', 'absence_deduction', 'bonus', 'commission', 'rounding'] as $key) {
            $row['totals'][$key] = $sum($lines, $key);
        }
        $row['totals_by_method'] = $lines->groupBy('payment_method')->map(fn (Collection $rows, string $method) => [
            'method' => $method,
            'employees' => $rows->count(),
            'net' => $sum($rows, 'net_pay'),
            'paid' => $sum($rows, 'paid_amount'),
        ])->sortKeys()->values()->all();
        $row['lines'] = $lines->map(fn (PayrollLine $line) => $this->line($line))->all();

        return $row;
    }

    /**
     * @return array<string, mixed>
     */
    public function line(PayrollLine $line): array
    {
        return [
            'id' => $line->id,
            'employee' => ['id' => $line->employee_id, 'code' => $line->employee_code, 'name' => $line->employee_name, 'designation' => $line->designation],
            'payment_method' => $line->payment_method,
            'bank_name' => $line->bank_name,
            'account_masked' => $line->account_masked,
            'structure' => [
                'basic' => $line->basic,
                'house_rent' => $line->house_rent,
                'medical' => $line->medical,
                'conveyance' => $line->conveyance,
                'other_allowance' => $line->other_allowance,
                'gross' => $line->structure_gross,
                'tds_monthly' => $line->tds_monthly,
                'pf_enabled' => (bool) $line->pf_enabled,
            ],
            'days_in_month' => (int) $line->days_in_month,
            'employment_days' => (int) $line->employment_days,
            'unpaid_days' => $line->unpaid_days,
            'unpaid_breakdown' => (object) $line->unpaid_breakdown,
            'attendance' => (object) $line->attendance,
            'overtime_hours' => $line->overtime_hours,
            'prorated_gross' => $line->prorated_gross,
            'absence_deduction' => $line->absence_deduction,
            'overtime_pay' => $line->overtime_pay,
            'bonus' => $line->bonus,
            // HR3c: sales commission — the net sales it was figured on and the percent at the time.
            'commission_sales' => $line->commission_sales,
            'commission_percent' => $line->commission_percent === null ? null : (string) $line->commission_percent,
            'commission' => $line->commission,
            'additions' => $line->additions,
            'additions_note' => $line->additions_note,
            'tds' => $line->tds,
            'tds_manual' => (bool) $line->tds_manual,
            'pf_employee' => $line->pf_employee,
            'pf_employer' => $line->pf_employer,
            'advance_recovery' => $line->advance_recovery,
            'advance_recovery_manual' => (bool) $line->advance_recovery_manual,
            'other_deductions' => $line->other_deductions,
            'other_deductions_note' => $line->other_deductions_note,
            'gross_earned' => $line->gross_earned,
            'total_deductions' => $line->total_deductions,
            'rounding' => $line->rounding,
            'net_pay' => $line->net_pay,
            'paid_amount' => $line->paid_amount,
            'remaining' => Decimal::sub((string) $line->net_pay, (string) $line->paid_amount, 2),
            'warnings' => $line->warnings ?? [],
        ];
    }

    /**
     * @param  Collection<int, SalaryStructure>  $structures
     * @return callable(SalaryStructure): array<string, mixed>
     */
    public function structures(string $organizationId, Collection $structures): callable
    {
        $users = $this->users->names($organizationId, $structures->pluck('created_by')->filter()->unique()->values()->all());

        return fn (SalaryStructure $s) => [
            'id' => $s->id,
            'effective_from' => $s->effective_from->toDateString(),
            'basic' => $s->basic,
            'house_rent' => $s->house_rent,
            'medical' => $s->medical,
            'conveyance' => $s->conveyance,
            'other_allowance' => $s->other_allowance,
            'gross' => $s->gross(),
            'tds_monthly' => $s->tds_monthly,
            'pf_enabled' => (bool) $s->pf_enabled,
            'notes' => $s->notes,
            'created_by' => $s->created_by === null ? null : ['id' => $s->created_by, 'name' => $users[$s->created_by] ?? null],
            'created_at' => $s->created_at->toIso8601String(),
        ];
    }

    /**
     * @param  Collection<int, EmployeeAdvance>  $advances
     * @return callable(EmployeeAdvance): array<string, mixed>
     */
    public function advances(string $organizationId, Collection $advances): callable
    {
        $employees = Employee::query()->whereKey($advances->pluck('employee_id')->unique()->values())->get(['id', 'code', 'name'])->keyBy('id');
        $users = $this->users->names($organizationId, $advances->pluck('created_by')->filter()->unique()->values()->all());

        return fn (EmployeeAdvance $a) => [
            'id' => $a->id,
            'number' => $a->number,
            'employee' => ['id' => $a->employee_id, 'code' => $employees[$a->employee_id]->code ?? null, 'name' => $employees[$a->employee_id]->name ?? null],
            'branch_id' => $a->branch_id,
            'kind' => $a->kind,
            'amount' => $a->amount,
            'given_on' => $a->given_on->toDateString(),
            'method' => $a->method,
            'reference' => $a->reference,
            'installment_amount' => $a->installment_amount,
            'start_period' => $a->start_period,
            'recovered_amount' => $a->recovered_amount,
            'remaining' => Decimal::sub((string) $a->amount, (string) $a->recovered_amount, 2),
            'status' => $a->status,
            'reason' => $a->reason,
            'created_by' => $a->created_by === null ? null : ['id' => $a->created_by, 'name' => $users[$a->created_by] ?? null],
            'created_at' => $a->created_at->toIso8601String(),
            'cancelled_at' => $a->cancelled_at?->toIso8601String(),
        ];
    }
}
