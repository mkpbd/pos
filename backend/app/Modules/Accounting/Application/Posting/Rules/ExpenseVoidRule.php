<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use Illuminate\Database\Query\Builder;

/**
 * A voided expense or other-income entry: the reverse of its journal.
 */
final class ExpenseVoidRule extends VoidRule
{
    protected function table(): string
    {
        return 'expenses';
    }

    protected function dateColumn(): string
    {
        return 'occurred_on';
    }

    protected function reverses(): string
    {
        return 'expense';
    }

    protected function label(): string
    {
        return 'expense';
    }

    /** Not the entries ExpenseRule leaves to ACC1b (on account, COD courier fees). */
    protected function documents(string $organizationId): Builder
    {
        return parent::documents($organizationId)->where('expenses.on_account', false)->where('expenses.method', '!=', 'cash_on_delivery');
    }
}
