<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * HR2: a salary advance or loan given to an employee, dated on its given-on day, on the
 * employee's branch (a cancellation is its own reversal journal):
 *   Dr employee advances / Cr the money account of the method
 */
final class EmployeeAdvanceRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'employee_advance';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $advance = DB::table('employee_advances')->where('organization_id', $organizationId)->where('id', $sourceId)
            ->first(['id', 'branch_id', 'number', 'kind', 'amount', 'method', 'given_on']);
        if ($advance === null) {
            return null;
        }
        $method = PayrollRunRule::moneyMethod($advance->method);

        return (new LineSet($advance->branch_id))
            ->debit(SystemAccount::EMPLOYEE_ADVANCES, (string) $advance->amount, $advance->kind === 'loan' ? 'Loan to an employee' : 'Salary advance')
            ->credit($this->support->moneyAccount($method, 'employee_advance', $advance->id), (string) $advance->amount, SaleRule::label($method))
            ->draft($this->support->day($advance->given_on), "Employee {$advance->kind} {$advance->number}", $advance->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('employee_advances')->where('organization_id', $organizationId)
            ->where('given_on', '>=', $fromDate)
            ->select('id as source_id');
    }
}
