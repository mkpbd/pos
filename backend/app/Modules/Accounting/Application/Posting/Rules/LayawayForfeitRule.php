<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Domain\SystemAccount;

/**
 * LAY1: the part of the deposits kept when a layaway is cancelled (no money moves):
 *   Dr store_credit (party: the customer) / Cr other_income
 */
final class LayawayForfeitRule extends LayawayPaymentRule
{
    public function sourceType(): string
    {
        return 'layaway_forfeit';
    }

    protected function kind(): string
    {
        return 'forfeit';
    }

    protected function memo(): string
    {
        return 'Layaway forfeit';
    }

    protected function lines(LineSet $lines, object $row): void
    {
        $lines->debit(SystemAccount::STORE_CREDIT, (string) $row->amount, 'Layaway deposit forfeited', 'customer', $row->customer_id)
            ->credit(SystemAccount::OTHER_INCOME, (string) $row->amount, 'Forfeited layaway deposit');
    }
}
