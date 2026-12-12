<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Domain\SystemAccount;

/**
 * LAY1: a deposit taken on a layaway (money in):
 *   Dr the money account of the method / Cr store_credit (party: the customer)
 */
final class LayawayDepositRule extends LayawayPaymentRule
{
    public function sourceType(): string
    {
        return 'layaway_deposit';
    }

    protected function kind(): string
    {
        return 'deposit';
    }

    protected function memo(): string
    {
        return 'Layaway deposit';
    }

    protected function lines(LineSet $lines, object $row): void
    {
        $lines->debit($this->support->moneyAccount((string) $row->method, $this->sourceType(), $row->id, $row->wallet), (string) $row->amount, SaleRule::label((string) $row->method, $row->wallet))
            ->credit(SystemAccount::STORE_CREDIT, (string) $row->amount, 'Layaway deposit', 'customer', $row->customer_id);
    }
}
