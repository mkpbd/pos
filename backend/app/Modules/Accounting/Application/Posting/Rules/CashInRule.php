<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

/**
 * Cash put into a drawer (change, top-up): Dr cash / Cr cash_transfers.
 */
final class CashInRule extends CashMovementRule
{
    public function sourceType(): string
    {
        return 'cash_in';
    }
}
