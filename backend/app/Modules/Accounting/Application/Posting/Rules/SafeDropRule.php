<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

/**
 * REG1: cash dropped from a drawer into the safe mid-shift — like any cash out,
 * Dr cash_transfers / Cr cash.
 */
final class SafeDropRule extends CashMovementRule
{
    public function sourceType(): string
    {
        return 'safe_drop';
    }
}
