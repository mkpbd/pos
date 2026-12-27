<?php

namespace App\Modules\StoredValue\Infrastructure;

use App\Modules\Customers\Application\Services\MoveCustomerRows;
use App\Modules\StoredValue\Application\Services\StoreCreditLedger;

/**
 * CU1c: store credit entries and gift cards of a merged customer. The balance is the sum of the
 * entries, so it moves with them; nobody can spend either customer's credit meanwhile.
 */
class MergeCustomerStoredValue extends MoveCustomerRows
{
    public function __construct(private readonly StoreCreditLedger $ledger)
    {
        parent::__construct(['store_credit_entries', 'gift_cards']);
    }

    public function lock(array $customerIds): void
    {
        foreach ($customerIds as $id) {
            $this->ledger->lock($id);
        }
    }
}
