<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * HR2: an approved payroll run (salary or festival bonus), dated on the period's last day (in a
 * locked period the journal writer moves it to the first open day), on the run's branch:
 *   Dr salaries          = gross earned + employer PF − other deductions + rounding
 *   Cr salaries payable  = net pay
 *   Cr TDS payable       = tax deducted at source
 *   Cr PF payable        = employee + employer provident fund
 *   Cr employee advances = advance recovery
 * The lines balance exactly (net = gross earned − TDS − employee PF − other − recovery + rounding).
 * TDS and PF are paid out later with a manual journal (Dr TDS / PF payable), not as an expense: they
 * are part of the salaries already.
 */
final class PayrollRunRule implements PostingRule
{
    public function sourceType(): string
    {
        return 'payroll_run';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $run = DB::table('payroll_runs')->where('organization_id', $organizationId)->where('id', $sourceId)->whereNotNull('approved_at')
            ->first(['id', 'branch_id', 'number', 'kind', 'period', 'festival_name']);
        if ($run === null) {
            return null;
        }
        $sums = DB::table('payroll_lines')->where('payroll_run_id', $run->id)
            ->selectRaw('COALESCE(SUM(gross_earned), 0) AS gross, COALESCE(SUM(pf_employer), 0) AS pf_employer, COALESCE(SUM(pf_employee), 0) AS pf_employee,
                COALESCE(SUM(other_deductions), 0) AS other, COALESCE(SUM(rounding), 0) AS rounding, COALESCE(SUM(net_pay), 0) AS net,
                COALESCE(SUM(tds), 0) AS tds, COALESCE(SUM(advance_recovery), 0) AS advances')
            ->first();
        $expense = Decimal::add(Decimal::sub(Decimal::add((string) $sums->gross, (string) $sums->pf_employer, 2), (string) $sums->other, 2), (string) $sums->rounding, 2);
        $what = $run->kind === 'bonus' ? "Festival bonus {$run->festival_name}" : 'Salaries';

        return (new LineSet($run->branch_id))
            ->debit(SystemAccount::SALARIES, $expense, "{$what} {$run->period}")
            ->credit(SystemAccount::SALARIES_PAYABLE, (string) $sums->net, 'Net pay')
            ->credit(SystemAccount::TDS_PAYABLE, (string) $sums->tds, 'Tax deducted at source')
            ->credit(SystemAccount::PF_PAYABLE, Decimal::add((string) $sums->pf_employee, (string) $sums->pf_employer, 2), 'Provident fund (employee + employer)')
            ->credit(SystemAccount::EMPLOYEE_ADVANCES, (string) $sums->advances, 'Advances recovered')
            ->draft(self::periodEnd($run->period), "Payroll {$run->number}: {$what} {$run->period}", $run->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('payroll_runs')->where('organization_id', $organizationId)->whereNotNull('approved_at')
            ->where('period', '>=', substr($fromDate, 0, 7))
            ->select('id as source_id');
    }

    public static function periodEnd(string $period): string
    {
        return CarbonImmutable::createFromFormat('!Y-m', $period)->endOfMonth()->toDateString();
    }

    /** The money account method of a payroll payment method (cash / bank / mobile). */
    public static function moneyMethod(string $method): string
    {
        return match ($method) {
            'bank' => 'bank_transfer',
            'mobile' => 'mobile_banking',
            default => $method,
        };
    }
}
