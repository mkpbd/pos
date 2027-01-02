<?php

namespace App\Modules\Sales\Application\Contracts;

use Carbon\CarbonInterface;
use Illuminate\Database\Query\Builder;

/**
 * CT3: what customers owe from documents of another module (online orders bought on credit).
 * Sales adds them to its own receivables — the balance, the credit limit, overdue dues, the
 * statement and the customer list — without depending on that module: the owner tags its
 * implementation with TAG in its service provider. Payments against these debts are ordinary
 * customer payments.
 */
interface CustomerDebtSource
{
    public const TAG = 'sales.customer_debts';

    /**
     * One row per document the customer owes for: `customer_id`, `id`, `at` (timestamptz: when
     * it became a debt), `due_date` (date, null = no pay-by date) and `net` (numeric: the
     * amount less what was credited against it). Keeps its own tenant scope.
     */
    public function debts(): Builder;

    /**
     * One row per document that will become a debt (an order placed on credit, not delivered
     * yet): `customer_id` and `amount`. It takes room in the credit limit but is not owed yet.
     */
    public function held(): Builder;

    /**
     * The same debts as entries of the customer's statement (positive = the customer owes
     * more); their sum is the sum of `net`.
     *
     * @param  list<string>|null  $branchIds  null = every branch
     * @return list<array{at: CarbonInterface, type: string, id: string, number: string, description: string, amount: string}>
     */
    public function entries(string $customerId, ?array $branchIds): array;
}
