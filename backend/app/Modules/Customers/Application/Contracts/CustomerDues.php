<?php

namespace App\Modules\Customers\Application\Contracts;

/**
 * R1: what customers owe from sales (opening balances not included) — for due reminders.
 * Implemented by the Sales module's CustomerCredit (receivables).
 */
interface CustomerDues
{
    /**
     * Outstanding dues per customer (currency scale), keyed by customer id.
     *
     * @param  list<string>  $customerIds
     * @return array<string, string>
     */
    public function dues(array $customerIds): array;

    /**
     * CT1: what is owed past its pay-by date, and the earliest pay-by date not settled yet
     * (past or coming; null = nothing with a pay-by date is open).
     *
     * @param  list<string>  $customerIds
     * @return array<string, array{overdue: string, pay_by: ?string}> keyed by customer id
     */
    public function overdue(array $customerIds): array;
}
