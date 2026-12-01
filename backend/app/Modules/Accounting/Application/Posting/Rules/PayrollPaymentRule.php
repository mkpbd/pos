<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * HR2: salary paid on a payroll line, dated on its paid-on day, on the run's branch:
 *   Dr salaries payable / Cr the money account of the method (cash / bank / mobile banking)
 */
final class PayrollPaymentRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'payroll_payment';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $payment = DB::table('payroll_payments as p')->join('payroll_runs as r', 'r.id', '=', 'p.payroll_run_id')
            ->join('payroll_lines as l', 'l.id', '=', 'p.payroll_line_id')
            ->where('p.organization_id', $organizationId)->where('p.id', $sourceId)
            ->first(['p.id', 'p.amount', 'p.method', 'p.paid_on', 'r.branch_id', 'r.number', 'l.employee_name']);
        if ($payment === null) {
            return null;
        }
        $method = PayrollRunRule::moneyMethod($payment->method);

        return (new LineSet($payment->branch_id))
            ->debit(SystemAccount::SALARIES_PAYABLE, (string) $payment->amount, "Salary paid: {$payment->employee_name}")
            ->credit($this->support->moneyAccount($method, 'payroll_payment', $payment->id), (string) $payment->amount, SaleRule::label($method))
            ->draft($this->support->day($payment->paid_on), "Salary payment {$payment->number}: {$payment->employee_name}", $payment->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('payroll_payments')->where('organization_id', $organizationId)
            ->where('paid_on', '>=', $fromDate)
            ->select('id as source_id');
    }
}
