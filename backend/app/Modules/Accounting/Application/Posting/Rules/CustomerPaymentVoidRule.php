<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

/**
 * CT2: a voided customer payment: the reverse of its journal (Dr receivables / Cr money).
 */
final class CustomerPaymentVoidRule extends VoidRule
{
    protected function table(): string
    {
        return 'customer_payments';
    }

    protected function dateColumn(): string
    {
        return 'created_at';
    }

    /** `created_at` is an instant: the window starts where the local day does. */
    protected function datedFrom(string $organizationId, string $fromDate): string
    {
        return $this->support->dayStart($organizationId, $fromDate);
    }

    protected function reverses(): string
    {
        return 'customer_payment';
    }

    protected function label(): string
    {
        return 'customer payment';
    }
}
