<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

/**
 * Cash taken out of a drawer (bank drop, safe): Dr cash_transfers / Cr cash.
 */
final class CashOutRule extends CashMovementRule
{
    public function sourceType(): string
    {
        return 'cash_out';
    }
}
