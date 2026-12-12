<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Application\Queries\AttendanceSummary;
use App\Modules\Hr\Application\Queries\SalesCommission;
use App\Modules\Hr\Application\Services\AdvanceBook;
use App\Modules\Hr\Application\Services\HrSettings;
use App\Modules\Hr\Domain\PayrollCalculator;
use App\Modules\Hr\Domain\SensitiveNumbers;
use App\Modules\Hr\Infrastructure\Models\Designation;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\PayrollLine;
use App\Modules\Hr\Infrastructure\Models\PayrollRun;
use App\Modules\Hr\Infrastructure\Models\SalaryStructure;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * HR2 §3: prepares a draft payroll run of a branch (a line per employee employed in the period
 * with a salary structure in force on its last day; the others are returned as skipped),
 * recalculates a draft (attendance and structures re-read, manual fields kept) and edits a draft
 * line (manual additions / deductions / TDS / advance recovery). See PayrollCalculator.
 */
class PreparePayrollRun
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
        private readonly HrSettings $settings,
        private readonly AttendanceSummary $attendance,
        private readonly AdvanceBook $advances,
        private readonly SequenceGenerator $sequences,
        private readonly AuditTrail $audit,
        private readonly OrganizationDate $today,
        // HR3c: the month's sales commission goes into a salary run.
        private readonly SalesCommission $commission,
    ) {}

    /**
     * @param  array{branch_id: string, kind: string, period: string, festival_name?: ?string, bonus_percent?: ?string, notes?: ?string}  $data
     * @return array{0: PayrollRun, 1: list<array{employee_id: string, code: string, name: string, reason: string}>}
     *
     * @throws BusinessRuleViolation PAYROLL_RUN_EXISTS, PAYROLL_NO_EMPLOYEES
     */
    public function __invoke(TenantUser $actor, array $data): array
    {
        $organizationId = $this->tenant->requireOrganization();
        if (! $this->branches->isActiveBranchOf($data['branch_id'], $organizationId) || ! $actor->canAccessBranch($data['branch_id'])) {
            throw ValidationException::withMessages(['branch_id' => ['The selected branch does not exist.']]);
        }
        if ($data['period'] > substr($this->today->today(), 0, 7)) {
            throw ValidationException::withMessages(['period' => ['A payroll cannot be prepared for a future month.']]);
        }
        $bonus = $data['kind'] === 'bonus';
        $festival = $bonus ? trim((string) ($data['festival_name'] ?? '')) : null;
        if ($bonus && $festival === '') {
            throw ValidationException::withMessages(['festival_name' => ['Name the festival of a bonus run.']]);
        }
        $percent = $bonus ? Decimal::round((string) ($data['bonus_percent'] ?? $this->settings->get($organizationId)['festival_bonus_percent']), 2) : null;

        try {
            return DB::transaction(function () use ($actor, $organizationId, $data, $festival, $percent) {
                $this->assertNoDuplicate($data['branch_id'], $data['period'], $data['kind'], $festival);
                $run = PayrollRun::query()->create([
                    'organization_id' => $organizationId,
                    'branch_id' => $data['branch_id'],
                    'number' => $this->sequences->next($organizationId, 'payroll_run', 'PAY-'),
                    'kind' => $data['kind'],
                    'period' => $data['period'],
                    'festival_name' => $festival,
                    'bonus_percent' => $percent,
                    'prepared_by' => (string) $actor->getAuthIdentifier(),
                    'notes' => filled($data['notes'] ?? null) ? trim((string) $data['notes']) : null,
                ]);
                $skipped = $this->build($run);
                if (! $run->lines()->exists()) {
                    throw new BusinessRuleViolation('PAYROLL_NO_EMPLOYEES', 'No employee of the branch has a salary (or is due a bonus) for this period.', ['skipped' => $skipped]);
                }
                $this->audit->record('payroll.run_prepared', $run, new: $this->auditFigures($run), context: ['skipped' => count($skipped)]);

                return [$run, $skipped];
            });
        } catch (UniqueConstraintViolationException) {
            throw new BusinessRuleViolation('PAYROLL_RUN_EXISTS', 'This branch already has a payroll run for this period.');
        }
    }

    /**
     * Re-reads attendance, structures and due advances, keeping the manual fields.
     *
     * @return list<array{employee_id: string, code: string, name: string, reason: string}> skipped
     */
    public function recalculate(PayrollRun $run): array
    {
        return DB::transaction(function () use ($run) {
            $this->lockDraft($run);
            $skipped = $this->build($run);
            $this->audit->record('payroll.run_recalculated', $run, new: $this->auditFigures($run));

            return $skipped;
        });
    }

    /**
     * @param  array{additions?: string, additions_note?: ?string, other_deductions?: string, other_deductions_note?: ?string, tds?: ?string, advance_recovery?: ?string}  $changes
     *
     * @throws BusinessRuleViolation PAYROLL_NOT_DRAFT, PAYROLL_NET_NEGATIVE
     */
    public function editLine(PayrollRun $run, PayrollLine $line, array $changes): PayrollLine
    {
        return DB::transaction(function () use ($run, $line, $changes) {
            $this->lockDraft($run);
            $line = PayrollLine::query()->whereKey($line->id)->lockForUpdate()->firstOrFail();
            $before = $this->manual($line) + ['net_pay' => (string) $line->net_pay];

            if (array_key_exists('advance_recovery', $changes) && $changes['advance_recovery'] !== null) {
                if ($run->kind !== 'salary') {
                    throw ValidationException::withMessages(['advance_recovery' => ['A bonus run recovers no advances.']]);
                }
                $remaining = $this->advances->remaining($line->employee_id);
                if (Decimal::compare($changes['advance_recovery'], $remaining) > 0) {
                    throw ValidationException::withMessages(['advance_recovery' => [__('At most what the employee still owes (:remaining).', ['remaining' => $remaining])]]);
                }
            }
            foreach (['additions', 'other_deductions'] as $key) {
                if (array_key_exists($key, $changes)) {
                    $line->{$key} = Decimal::round((string) $changes[$key], 2);
                }
            }
            foreach (['additions_note', 'other_deductions_note'] as $key) {
                if (array_key_exists($key, $changes)) {
                    $line->{$key} = filled($changes[$key]) ? trim((string) $changes[$key]) : null;
                }
            }
            foreach (['tds', 'advance_recovery'] as $key) {
                if (array_key_exists($key, $changes)) {
                    $line->{$key.'_manual'} = $changes[$key] !== null;
                    $line->{$key} = $changes[$key] === null ? '0' : Decimal::round((string) $changes[$key], 2);
                }
            }

            $settings = $this->settings->get($run->organization_id);
            $figures = $run->kind === 'salary'
                ? PayrollCalculator::salary($this->structureOf($line), $this->attendanceOf($line), $settings, $this->manualInput($line), $this->advances->due([$line->employee_id], $run->period)[$line->employee_id] ?? '0')
                : PayrollCalculator::bonus((string) $line->bonus, $settings, $this->manualInput($line));
            foreach (['tds', 'other_deductions', 'advance_recovery'] as $key) {
                if (array_key_exists($key, $changes) && $changes[$key] !== null && Decimal::compare($figures[$key], Decimal::round((string) $changes[$key], 2)) !== 0) {
                    throw new BusinessRuleViolation('PAYROLL_NET_NEGATIVE', 'The deductions would be more than the earnings of this line.', ['field' => $key, 'most' => $figures[$key]]);
                }
            }
            $line->fill($this->figureColumns($figures))->save();
            $this->refreshTotals($run);
            $this->audit->record('payroll.line_edited', $run, $before, $this->manual($line) + ['net_pay' => (string) $line->net_pay], ['line_id' => $line->id, 'employee_id' => $line->employee_id]);

            return $line;
        });
    }

    public function refreshTotals(PayrollRun $run): void
    {
        $sums = $run->lines()->selectRaw('COALESCE(SUM(gross_earned), 0) AS gross, COALESCE(SUM(total_deductions), 0) AS deductions, COALESCE(SUM(net_pay), 0) AS net, COALESCE(SUM(paid_amount), 0) AS paid')
            ->toBase()->first();
        $run->fill([
            'total_gross' => (string) $sums->gross,
            'total_deductions' => (string) $sums->deductions,
            'total_net' => (string) $sums->net,
            'total_paid' => (string) $sums->paid,
        ])->save();
    }

    /**
     * (Re)computes every line of the run.
     *
     * @return list<array{employee_id: string, code: string, name: string, reason: string}> skipped
     */
    private function build(PayrollRun $run): array
    {
        $organizationId = $run->organization_id;
        $settings = $this->settings->get($organizationId);
        $periodEnd = $run->periodEnd();
        $summary = collect($this->attendance->forMonth($organizationId, $run->branch_id, $run->period))->keyBy('employee_id');
        $ids = $summary->keys()->all();
        $employees = Employee::query()->whereKey($ids)->get()->keyBy('id');
        $designations = Designation::query()->whereKey($employees->pluck('designation_id')->filter()->unique()->values())->pluck('name', 'id');
        $structures = SalaryStructure::inForce($ids, $periodEnd);
        $due = $run->kind === 'salary' ? $this->advances->due($ids, $run->period) : [];
        $commission = $run->kind === 'salary' ? $this->commission->forMonth($organizationId, $run->branch_id, $run->period, $ids) : [];
        $existing = $run->lines()->get()->keyBy('employee_id');

        $skipped = [];
        $kept = [];
        foreach ($summary as $id => $row) {
            /** @var Employee $employee */
            $employee = $employees[$id];
            $structure = $structures[$id] ?? null;
            $skip = function (string $reason) use (&$skipped, $id, $employee) {
                $skipped[] = ['employee_id' => $id, 'code' => $employee->code, 'name' => $employee->name, 'reason' => $reason];
            };
            if ($structure === null) {
                $skip('no_salary_structure');

                continue;
            }
            /** @var ?PayrollLine $line */
            $line = $existing[$id] ?? null;
            $manual = $line === null ? ['additions' => '0', 'other_deductions' => '0', 'tds' => null, 'advance_recovery' => null] : $this->manualInput($line);
            $attendance = $row + ['service_months' => $this->serviceMonths($employee, $periodEnd)];

            if ($run->kind === 'bonus') {
                $amount = PayrollCalculator::festivalBonus((string) $structure->basic, (string) $run->bonus_percent, $attendance['service_months'], $settings['festival_bonus_min_service_months'], $settings['festival_bonus_prorate']);
                if ($amount === null) {
                    $skip('not_eligible');

                    continue;
                }
                $figures = PayrollCalculator::bonus($amount, $settings, $manual);
            } else {
                $figures = PayrollCalculator::salary(
                    ['basic' => (string) $structure->basic, 'gross' => $structure->gross(), 'tds_monthly' => (string) $structure->tds_monthly, 'pf_enabled' => $structure->pf_enabled],
                    $attendance, $settings, $manual, $due[$id] ?? '0', $commission[$id] ?? null,
                );
            }

            $account = match ($employee->payment_method) {
                'bank' => SensitiveNumbers::lastFour($employee->bank_account),
                'mobile' => SensitiveNumbers::phone($employee->mobile_wallet),
                default => null,
            };
            $attributes = [
                'organization_id' => $organizationId,
                'payroll_run_id' => $run->id,
                'employee_id' => $id,
                'employee_code' => $employee->code,
                'employee_name' => $employee->name,
                'designation' => $employee->designation_id === null ? null : ($designations[$employee->designation_id] ?? null),
                'payment_method' => $employee->payment_method,
                'bank_name' => $employee->payment_method === 'bank' ? $employee->bank_name : null,
                'account_masked' => $account,
                'salary_structure_id' => $structure->id,
                'basic' => $structure->basic,
                'house_rent' => $structure->house_rent,
                'medical' => $structure->medical,
                'conveyance' => $structure->conveyance,
                'other_allowance' => $structure->other_allowance,
                'structure_gross' => $structure->gross(),
                'tds_monthly' => $structure->tds_monthly,
                'pf_enabled' => $structure->pf_enabled,
                'days_in_month' => $row['days_in_month'],
                'employment_days' => $row['employment_days'],
                'attendance' => array_diff_key($attendance, array_flip(['employee_id', 'code', 'name'])),
            ] + $this->figureColumns($figures);
            $line === null ? PayrollLine::query()->create($attributes) : $line->fill($attributes)->save();
            $kept[] = $id;
        }
        $run->lines()->whereNotIn('employee_id', $kept)->delete();
        $this->refreshTotals($run);

        return $skipped;
    }

    /**
     * @param  array<string, mixed>  $figures
     * @return array<string, mixed>
     */
    private function figureColumns(array $figures): array
    {
        return array_intersect_key($figures, array_flip([
            'unpaid_days', 'unpaid_breakdown', 'overtime_hours', 'prorated_gross', 'absence_deduction', 'overtime_pay', 'bonus', 'commission_sales', 'commission_percent', 'commission', 'additions',
            'tds', 'pf_employee', 'pf_employer', 'advance_recovery', 'other_deductions', 'gross_earned', 'total_deductions', 'rounding', 'net_pay', 'warnings',
        ]));
    }

    /**
     * @return array{additions: string, other_deductions: string, tds: ?string, advance_recovery: ?string}
     */
    private function manualInput(PayrollLine $line): array
    {
        return [
            'additions' => (string) $line->additions,
            'other_deductions' => (string) $line->other_deductions,
            'tds' => $line->tds_manual ? (string) $line->tds : null,
            'advance_recovery' => $line->advance_recovery_manual ? (string) $line->advance_recovery : null,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function manual(PayrollLine $line): array
    {
        return [
            'additions' => (string) $line->additions,
            'additions_note' => $line->additions_note,
            'other_deductions' => (string) $line->other_deductions,
            'other_deductions_note' => $line->other_deductions_note,
            'tds' => $line->tds_manual ? (string) $line->tds : null,
            'advance_recovery' => $line->advance_recovery_manual ? (string) $line->advance_recovery : null,
        ];
    }

    /**
     * @return array{basic: string, gross: string, tds_monthly: string, pf_enabled: bool}
     */
    private function structureOf(PayrollLine $line): array
    {
        return ['basic' => (string) $line->basic, 'gross' => (string) $line->structure_gross, 'tds_monthly' => (string) $line->tds_monthly, 'pf_enabled' => (bool) $line->pf_enabled];
    }

    /**
     * @return array{days_in_month: int, employment_days: int, absent: int, late: int, half_day: int, leave_unpaid: string, unmarked: int, overtime_hours: string}
     */
    private function attendanceOf(PayrollLine $line): array
    {
        $a = $line->attendance;

        return [
            'days_in_month' => (int) $line->days_in_month,
            'employment_days' => (int) $line->employment_days,
            'absent' => (int) ($a['absent'] ?? 0),
            'late' => (int) ($a['late'] ?? 0),
            'half_day' => (int) ($a['half_day'] ?? 0),
            'leave_unpaid' => (string) ($a['leave_unpaid'] ?? '0'),
            'unmarked' => (int) ($a['unmarked'] ?? 0),
            'overtime_hours' => (string) ($a['overtime_hours'] ?? '0'),
        ];
    }

    /** Whole months of service completed by the end of $periodEnd. */
    private function serviceMonths(Employee $employee, string $periodEnd): int
    {
        $joined = CarbonImmutable::parse($employee->joined_on->toDateString());
        $end = CarbonImmutable::createFromFormat('!Y-m-d', $periodEnd)->addDay();

        return $joined >= $end ? 0 : (int) floor($joined->diffInMonths($end));
    }

    private function lockDraft(PayrollRun $run): void
    {
        $locked = PayrollRun::query()->whereKey($run->id)->lockForUpdate()->firstOrFail();
        if ($locked->status !== 'draft') {
            throw new BusinessRuleViolation('PAYROLL_NOT_DRAFT', 'Only a draft payroll run can be changed.');
        }
    }

    private function assertNoDuplicate(string $branchId, string $period, string $kind, ?string $festival): void
    {
        $exists = PayrollRun::query()->where('branch_id', $branchId)->where('period', $period)->where('kind', $kind)->where('status', '<>', 'cancelled')
            ->when($festival !== null, fn ($q) => $q->whereRaw('lower(festival_name) = lower(?)', [$festival]))
            ->exists();
        if ($exists) {
            throw new BusinessRuleViolation('PAYROLL_RUN_EXISTS', 'This branch already has a payroll run for this period.');
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function auditFigures(PayrollRun $run): array
    {
        return [
            'number' => $run->number,
            'kind' => $run->kind,
            'period' => $run->period,
            'branch_id' => $run->branch_id,
            'employees' => $run->lines()->count(),
            'total_gross' => (string) $run->total_gross,
            'total_deductions' => (string) $run->total_deductions,
            'total_net' => (string) $run->total_net,
        ];
    }
}
