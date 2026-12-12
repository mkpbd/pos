<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Domain\SystemAccount;

/**
 * LAY1: deposits paid back when a layaway is cancelled (money out):
 *   Dr store_credit (party: the customer) / Cr the money account of the method
 */
final class LayawayRefundRule extends LayawayPaymentRule
{
    public function sourceType(): string
    {
        return 'layaway_refund';
    }

    protected function kind(): string
    {
        return 'refund';
    }

    protected function memo(): string
    {
        return 'Layaway refund';
    }

    protected function lines(LineSet $lines, object $row): void
    {
        $lines->debit(SystemAccount::STORE_CREDIT, (string) $row->amount, 'Layaway deposit refunded', 'customer', $row->customer_id)
            ->credit($this->support->moneyAccount((string) $row->method, $this->sourceType(), $row->id, $row->wallet), (string) $row->amount, SaleRule::label((string) $row->method, $row->wallet));
    }
}
