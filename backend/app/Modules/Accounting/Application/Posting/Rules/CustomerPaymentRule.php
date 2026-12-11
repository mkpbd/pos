<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A customer's due payment, dated on its local day:
 *   Dr the money account of the method / Cr receivables (party: the customer)
 */
final class CustomerPaymentRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'customer_payment';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $payment = DB::table('customer_payments')->where('organization_id', $organizationId)->where('id', $sourceId)
            ->first(['id', 'branch_id', 'customer_id', 'number', 'amount', 'method', 'wallet', 'created_at']);
        if ($payment === null) {
            return null;
        }

        return (new LineSet($payment->branch_id))
            ->debit($this->support->moneyAccount($payment->method, 'customer_payment', $payment->id, $payment->wallet), (string) $payment->amount, SaleRule::label($payment->method, $payment->wallet))
            ->credit(SystemAccount::RECEIVABLES, (string) $payment->amount, 'Payment received', 'customer', $payment->customer_id)
            ->draft($this->support->localDate($organizationId, $payment->created_at), "Customer payment {$payment->number}", $payment->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('customer_payments')->where('organization_id', $organizationId)
            ->where('created_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->select('id as source_id');
    }
}
