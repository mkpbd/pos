<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Domain\SystemAccount;

/**
 * A manager's manual store-credit correction (no money moves; signed amount, with a reason):
 *   increase: Dr promotional_vouchers / Cr store_credit (party: the customer)
 *   decrease: the reverse
 */
final class StoreCreditAdjustmentRule extends StoreCreditEntryRule
{
    public function sourceType(): string
    {
        return 'store_credit_adjustment';
    }

    protected function entryType(): string
    {
        return 'adjustment';
    }

    protected function memo(): string
    {
        return 'Store credit adjustment';
    }

    protected function lines(LineSet $lines, object $entry): void
    {
        // LineSet turns a negative amount (a decrease) into the reverse lines.
        $lines->debit(SystemAccount::PROMOTIONAL_VOUCHERS, (string) $entry->amount, $entry->note)
            ->credit(SystemAccount::STORE_CREDIT, (string) $entry->amount, $entry->note, 'customer', $entry->customer_id);
    }
}
