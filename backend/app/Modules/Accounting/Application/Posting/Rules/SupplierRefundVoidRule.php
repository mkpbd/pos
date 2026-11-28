<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

/**
 * A voided supplier refund: the reverse of its journal (Dr payables / Cr money).
 */
final class SupplierRefundVoidRule extends VoidRule
{
    protected function table(): string
    {
        return 'supplier_refunds';
    }

    protected function dateColumn(): string
    {
        return 'received_on';
    }

    protected function reverses(): string
    {
        return 'supplier_refund';
    }

    protected function label(): string
    {
        return 'supplier refund';
    }
}
