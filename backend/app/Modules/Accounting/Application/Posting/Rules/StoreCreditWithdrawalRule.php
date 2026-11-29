<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * Store credit paid out to the customer (receipt ADW-…; the entry's amount is negative):
 *   Dr store_credit (party: the customer) / Cr the money account of the method
 */
final class StoreCreditWithdrawalRule extends StoreCreditEntryRule
{
    public function sourceType(): string
    {
        return 'store_credit_withdrawal';
    }

    protected function entryType(): string
    {
        return 'withdrawal';
    }

    protected function memo(): string
    {
        return 'Store credit paid out';
    }

    protected function lines(LineSet $lines, object $entry): void
    {
        $amount = Decimal::negate((string) $entry->amount, 2);
        $lines->debit(SystemAccount::STORE_CREDIT, $amount, 'Store credit paid out', 'customer', $entry->customer_id)
            ->credit($this->support->moneyAccount((string) $entry->method, $this->sourceType(), $entry->id), $amount, SaleRule::label((string) $entry->method));
    }
}
