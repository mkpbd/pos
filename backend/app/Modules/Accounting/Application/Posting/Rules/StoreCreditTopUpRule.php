<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Domain\SystemAccount;

/**
 * A customer advance (store-credit top-up, receipt ADV-…):
 *   Dr the money account of the method / Cr store_credit (party: the customer)
 */
final class StoreCreditTopUpRule extends StoreCreditEntryRule
{
    public function sourceType(): string
    {
        return 'store_credit_top_up';
    }

    protected function entryType(): string
    {
        return 'top_up';
    }

    protected function memo(): string
    {
        return 'Store credit advance';
    }

    protected function lines(LineSet $lines, object $entry): void
    {
        $lines->debit($this->support->moneyAccount((string) $entry->method, $this->sourceType(), $entry->id), (string) $entry->amount, SaleRule::label((string) $entry->method))
            ->credit(SystemAccount::STORE_CREDIT, (string) $entry->amount, 'Advance received', 'customer', $entry->customer_id);
    }
}
