<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

/**
 * A voided supplier payment: the reverse of its journal (Dr money / Cr payables).
 */
final class SupplierPaymentVoidRule extends VoidRule
{
    protected function table(): string
    {
        return 'supplier_payments';
    }

    protected function dateColumn(): string
    {
        return 'paid_on';
    }

    protected function reverses(): string
    {
        return 'supplier_payment';
    }

    protected function label(): string
    {
        return 'supplier payment';
    }
}
