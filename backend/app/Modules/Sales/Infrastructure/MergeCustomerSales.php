<?php

namespace App\Modules\Sales\Infrastructure;

use App\Modules\Customers\Application\Services\MoveCustomerRows;
use App\Modules\Sales\Application\Services\CustomerCredit;

/**
 * CU1c: shop sales, returns and due payments of a merged customer. What they owe is computed
 * from these rows, so it moves with them; credit sales of either customer wait meanwhile.
 */
class MergeCustomerSales extends MoveCustomerRows
{
    public function __construct(private readonly CustomerCredit $credit)
    {
        parent::__construct(['sales', 'sale_returns', 'customer_payments']);
    }

    public function lock(array $customerIds): void
    {
        foreach ($customerIds as $id) {
            $this->credit->lock($id);
        }
    }
}
