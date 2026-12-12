<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Hr\Application\Actions\DecidePayrollRun;
use App\Modules\Hr\Application\Actions\PayPayrollRun;
use App\Modules\Hr\Application\Actions\PreparePayrollRun;
use App\Modules\Hr\Infrastructure\Documents\PayrollDocuments;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\PayrollLine;
use App\Modules\Hr\Infrastructure\Models\PayrollRun;
use App\Modules\Hr\Presentation\Http\Support\PayrollPresenter;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * HR2 §3–§4, §6b: payroll runs — list, prepare, detail, draft line edits, recalculate, approve,
 * cancel, pay, bank / bKash advice CSV, the salary sheet (PDF / CSV) and payslips. Runs of
 * branches the user cannot reach answer 404.
 */
class PayrollRunController
{
    public function __construct(private readonly PayrollPresenter $presenter) {}

    /**
     * Payroll runs
     *
     * Filters: `branch_id`, `period` (YYYY-MM), `kind` (salary|bonus), `status`. Newest period first.
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'branch_id' => ['sometimes', 'uuid'],
            'period' => ['sometimes', 'date_format:Y-m'],
            'kind' => ['sometimes', Rule::in(PayrollRun::KINDS)],
            'status' => ['sometimes', Rule::in(PayrollRun::STATUSES)],
        ]);
        $accessible = $this->user($request)->accessibleBranchIds();
        $query = PayrollRun::query()
            ->when($accessible !== null, fn (Builder $q) => $q->whereIn('branch_id', $accessible))
            ->when($request->query('branch_id'), fn (Builder $q, string $v) => $q->where('branch_id', $v))
            ->when($request->query('period'), fn (Builder $q, string $v) => $q->where('period', $v))
            ->when($request->query('kind'), fn (Builder $q, string $v) => $q->where('kind', $v))
            ->when($request->query('status'), fn (Builder $q, string $v) => $q->where('status', $v))
            ->orderByDesc('period')->orderByDesc('created_at');
        $page = $query->paginate(ListQuery::perPage($request));
        $present = $this->presenter->runs(collect($page->items()));

        return ApiResponse::paginated($page, fn (PayrollRun $r) => new JsonResource($present($r)));
    }

    /**
     * Prepare a payroll run
     *
     * `{branch_id, kind: salary|bonus, period: YYYY-MM, festival_name? (bonus), bonus_percent? (bonus;
     * default the setting), notes?}`. `meta.skipped`: employees without a salary structure
     * (`no_salary_structure`) or not due a bonus (`not_eligible`). 422 PAYROLL_RUN_EXISTS / PAYROLL_NO_EMPLOYEES.
     */
    public function store(Request $request, PreparePayrollRun $prepare): JsonResponse
    {
        $data = $request->validate([
            'branch_id' => ['required', 'uuid'],
            'kind' => ['required', Rule::in(PayrollRun::KINDS)],
            'period' => ['required', 'date_format:Y-m'],
            'festival_name' => ['nullable', 'required_if:kind,bonus', 'string', 'max:100'],
            'bonus_percent' => ['nullable', 'decimal:0,2', 'between:0,1000'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ]);
        [$run, $skipped] = $prepare($this->user($request), $data);

        return ApiResponse::success($this->presenter->run($run), 201, ['skipped' => $skipped]);
    }

    public function show(Request $request, PayrollRun $payrollRun): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $payrollRun->branch_id);

        return ApiResponse::success($this->presenter->run($payrollRun));
    }

    /**
     * Edit a draft line
     *
     * `{additions?, additions_note?, other_deductions?, other_deductions_note?, tds?, advance_recovery?}`;
     * `tds` / `advance_recovery` NULL = back to the automatic figure. 422 PAYROLL_NOT_DRAFT / PAYROLL_NET_NEGATIVE.
     */
    public function updateLine(Request $request, PayrollRun $payrollRun, string $lineId, PreparePayrollRun $prepare): JsonResponse
    {
        $line = $this->line($request, $payrollRun, $lineId);
        $money = ['decimal:0,2', 'min:0', 'max:999999999999'];
        $data = $request->validate([
            'additions' => ['sometimes', 'required', ...$money],
            'additions_note' => ['sometimes', 'nullable', 'string', 'max:255'],
            'other_deductions' => ['sometimes', 'required', ...$money],
            'other_deductions_note' => ['sometimes', 'nullable', 'string', 'max:255'],
            'tds' => ['sometimes', 'nullable', ...$money],
            'advance_recovery' => ['sometimes', 'nullable', ...$money],
        ]);
        $prepare->editLine($payrollRun, $line, $data);

        return ApiResponse::success($this->presenter->run($payrollRun->refresh()));
    }

    public function recalculate(Request $request, PayrollRun $payrollRun, PreparePayrollRun $prepare): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $payrollRun->branch_id);
        $skipped = $prepare->recalculate($payrollRun);

        return ApiResponse::success($this->presenter->run($payrollRun->refresh()), 200, ['skipped' => $skipped]);
    }

    /**
     * Approve (posts the run to the books)
     *
     * 422 PAYROLL_NOT_DRAFT, SELF_APPROVAL (the preparer cannot approve), PAYROLL_BLOCKING_WARNINGS, ADVANCE_CHANGED.
     */
    public function approve(Request $request, PayrollRun $payrollRun, DecidePayrollRun $decide): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $payrollRun->branch_id);

        return ApiResponse::success($this->presenter->run($decide->approve($this->user($request), $payrollRun)));
    }

    /**
     * Cancel
     *
     * `{reason?}`. A draft with payroll.manage; an approved unpaid run also needs payroll.approve (reversing journal,
     * advance recoveries given back). 422 PAYROLL_PAID once anything is paid, PAYROLL_NOT_CANCELLABLE when cancelled.
     */
    public function cancel(Request $request, PayrollRun $payrollRun, DecidePayrollRun $decide): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $payrollRun->branch_id);
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:255']]);
        $run = $decide->cancel($this->user($request), $payrollRun, $data['reason'] ?? null, $request->user()->can('payroll.approve'));

        return ApiResponse::success($this->presenter->run($run));
    }

    /**
     * Pay salaries
     *
     * `{paid_on, all?: true, method?: cash|bank|mobile, reference?, lines?: [{line_id, amount?, method?, reference?}]}` —
     * each listed line in full unless an amount is given, by the employee's method unless overridden.
     * Idempotency-Key required. 422 PAYROLL_NOT_APPROVED / ALREADY_PAID / PAYMENT_EXCEEDS_NET.
     * `meta.payments`: [{id, line_id, amount, method}].
     */
    public function pay(Request $request, PayrollRun $payrollRun, PayPayrollRun $pay, OrganizationDate $today): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $payrollRun->branch_id);
        $methods = Rule::in(Employee::PAYMENT_METHODS);
        $data = $request->validate([
            'paid_on' => ['required', 'date_format:Y-m-d', 'before_or_equal:'.$today->today()],
            'all' => ['sometimes', 'boolean'],
            'method' => ['nullable', $methods],
            'reference' => ['nullable', 'string', 'max:100'],
            'lines' => ['required_without:all', 'array', 'min:1', 'max:1000'],
            'lines.*.line_id' => ['required', 'uuid', 'distinct'],
            'lines.*.amount' => ['nullable', 'decimal:0,2', 'gt:0'],
            'lines.*.method' => ['nullable', $methods],
            'lines.*.reference' => ['nullable', 'string', 'max:100'],
        ]);
        if (! filter_var($data['all'] ?? false, FILTER_VALIDATE_BOOLEAN) && empty($data['lines'])) {
            $request->validate(['lines' => ['required']]);
        }
        $data['all'] = filter_var($data['all'] ?? false, FILTER_VALIDATE_BOOLEAN);
        [$run, $payments] = $pay($this->user($request), $payrollRun, $data);

        return ApiResponse::success($this->presenter->run($run), 200, ['payments' => array_map(fn ($p) => [
            'id' => $p->id, 'line_id' => $p->payroll_line_id, 'amount' => $p->amount, 'method' => $p->method,
        ], $payments)]);
    }

    /**
     * Bank / bKash advice (CSV)
     *
     * `?method=bank|mobile`: name, bank, account or wallet number in full, amount still owed and the
     * reference of every line paid that way (approved / paid runs). Audited without the numbers.
     */
    public function advice(Request $request, PayrollRun $payrollRun, AuditTrail $audit): Response
    {
        $this->presenter->assertVisible($this->user($request), $payrollRun->branch_id);
        $data = $request->validate(['method' => ['required', Rule::in(['bank', 'mobile'])], 'format' => ['sometimes', Rule::in(['csv'])]]);
        if (! in_array($payrollRun->status, ['approved', 'paid'], true)) {
            throw new BusinessRuleViolation('PAYROLL_NOT_APPROVED', 'Approve the payroll run first.');
        }
        $lines = $payrollRun->lines()->where('payment_method', $data['method'])->whereColumn('paid_amount', '<', 'net_pay')->orderBy('employee_name')->get();
        $employees = Employee::query()->whereKey($lines->pluck('employee_id'))->get(['id', 'bank_name', 'bank_account', 'mobile_wallet'])->keyBy('id');
        $rows = [$data['method'] === 'bank' ? ['Name', 'Code', 'Bank', 'Account number', 'Amount', 'Reference'] : ['Name', 'Code', 'Wallet number', 'Amount', 'Reference']];
        $total = '0.00';
        foreach ($lines as $line) {
            /** @var PayrollLine $line */
            $employee = $employees[$line->employee_id] ?? null;
            $amount = Decimal::sub((string) $line->net_pay, (string) $line->paid_amount, 2);
            $total = Decimal::add($total, $amount, 2);
            $reference = $payrollRun->number.' '.$line->employee_code;
            $rows[] = $data['method'] === 'bank'
                ? [$line->employee_name, $line->employee_code, $employee?->bank_name, $employee?->bank_account, $amount, $reference]
                : [$line->employee_name, $line->employee_code, $employee?->mobile_wallet, $amount, $reference];
        }
        $audit->record('payroll.advice_downloaded', $payrollRun, context: ['number' => $payrollRun->number, 'method' => $data['method'], 'lines' => $lines->count(), 'total' => $total]);

        return $this->csv($rows, "{$data['method']}-advice-{$payrollRun->number}.csv");
    }

    /**
     * Salary sheet
     *
     * `?format=pdf` (default, landscape) or `csv`.
     */
    public function salarySheet(Request $request, PayrollRun $payrollRun, PayrollDocuments $documents): Response
    {
        $this->presenter->assertVisible($this->user($request), $payrollRun->branch_id);
        $data = $request->validate(['format' => ['sometimes', Rule::in(['pdf', 'csv'])]]);
        if (($data['format'] ?? 'pdf') === 'csv') {
            $rows = [['Code', 'Name', 'Designation', 'Gross', 'Days in month', 'Employment days', 'Unpaid days', 'Prorated gross', 'Absence deduction',
                'Overtime hours', 'Overtime pay', 'Bonus', 'Commission sales', 'Commission', 'Additions', 'Gross earned', 'TDS', 'PF (employee)', 'PF (employer)', 'Advance recovery',
                'Other deductions', 'Total deductions', 'Rounding', 'Net pay', 'Paid', 'Paid by', 'Account']];
            foreach ($payrollRun->lines()->orderBy('employee_name')->orderBy('employee_code')->get() as $l) {
                $rows[] = [$l->employee_code, $l->employee_name, $l->designation, $l->structure_gross, $l->days_in_month, $l->employment_days, $l->unpaid_days,
                    $l->prorated_gross, $l->absence_deduction, $l->overtime_hours, $l->overtime_pay, $l->bonus, $l->commission_sales, $l->commission, $l->additions, $l->gross_earned, $l->tds,
                    $l->pf_employee, $l->pf_employer, $l->advance_recovery, $l->other_deductions, $l->total_deductions, $l->rounding, $l->net_pay,
                    $l->paid_amount, $l->payment_method, $l->account_masked];
            }

            return $this->csv($rows, "salary-sheet-{$payrollRun->number}-{$payrollRun->period}.csv");
        }

        return $this->pdf($documents->salarySheet($payrollRun), PayrollDocuments::filename($payrollRun));
    }

    public function payslip(Request $request, PayrollRun $payrollRun, string $lineId, PayrollDocuments $documents): Response
    {
        $line = $this->line($request, $payrollRun, $lineId);

        return $this->pdf($documents->payslip($payrollRun, $line), PayrollDocuments::filename($payrollRun, $line));
    }

    private function line(Request $request, PayrollRun $run, string $lineId): PayrollLine
    {
        $this->presenter->assertVisible($this->user($request), $run->branch_id);

        return PayrollLine::query()->where('payroll_run_id', $run->id)->whereKey($lineId)->first() ?? throw new NotFoundHttpException;
    }

    private function pdf(string $bytes, string $filename): Response
    {
        return response($bytes, 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'inline; filename="'.$filename.'"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    /**
     * @param  list<list<mixed>>  $rows
     */
    private function csv(array $rows, string $filename): Response
    {
        $handle = fopen('php://temp', 'r+');
        fwrite($handle, "\xEF\xBB\xBF");
        foreach ($rows as $row) {
            // Leading = + - @ would run as formulas in a spreadsheet.
            fputcsv($handle, array_map(fn ($v) => is_string($v) && ! is_numeric($v) && preg_match('/^[=+\-@]/', $v) ? "'".$v : $v, $row), escape: '');
        }
        rewind($handle);
        $body = (string) stream_get_contents($handle);
        fclose($handle);

        return response($body, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="'.$filename.'"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    private function user(Request $request): TenantUser
    {
        return $request->user();
    }
}
