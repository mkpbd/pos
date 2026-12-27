<?php

namespace App\Modules\Customers\Application\Contracts;

/**
 * CU1c: a module's part of merging a duplicate customer into another one. Each module moves its
 * own rows; Customers depends on no module for it. Implementations are tagged with TAG in their
 * module's service provider — plain tables through MoveCustomerRows::register().
 *
 * A test fails when a table has a foreign key to `customers` and no step names it.
 */
interface CustomerMergeStep
{
    public const TAG = 'customers.merge_steps';

    /** @return list<string> the tables with a customer that this step looks after */
    public function tables(): array;

    /**
     * How many rows of the duplicate would move, keyed by table.
     *
     * @return array<string, int>
     */
    public function counts(string $fromId): array;

    /**
     * Serialises on whatever the module locks when it changes a customer's money or points, for
     * both customers. Called first, inside the merge's transaction.
     *
     * @param  list<string>  $customerIds  sorted, so two merges never wait for each other
     */
    public function lock(array $customerIds): void;

    /**
     * Moves the rows, inside the merge's transaction. The duplicate is already archived and its
     * `merged_into_id` set (append-only tables only accept a customer change that follows it).
     */
    public function merge(string $fromId, string $intoId): void;
}
