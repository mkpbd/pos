<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Money paid to a supplier, dated on its paid-on day (a void is its own reversal journal):
 *   Dr payables (party: the supplier) / Cr the money account of the method
 */
final class SupplierPaymentRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'supplier_payment';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $payment = DB::table('supplier_payments')->where('organization_id', $organizationId)->where('id', $sourceId)
            ->first(['id', 'branch_id', 'number', 'supplier_id', 'amount', 'method', 'paid_on']);
        if ($payment === null) {
            return null;
        }

        return (new LineSet($payment->branch_id))
            ->debit(SystemAccount::PAYABLES, (string) $payment->amount, 'Paid to the supplier', 'supplier', $payment->supplier_id)
            ->credit($this->support->moneyAccount($payment->method, 'supplier_payment', $payment->id), (string) $payment->amount, SaleRule::label($payment->method))
            ->draft($this->support->day($payment->paid_on), "Supplier payment {$payment->number}", $payment->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('supplier_payments')->where('organization_id', $organizationId)
            ->where('paid_on', '>=', $fromDate)
            ->select('id as source_id');
    }
}
