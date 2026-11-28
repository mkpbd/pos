<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * An entry of the Expenses module, dated on its day (a void is its own reversal journal):
 *   expense: Dr the category's expense account (a child of 6010) / Cr the money account
 *   income:  Dr the money account / Cr other_income
 * Expenses carry no VAT. Entries other documents book (a landed cost voucher's share owed on
 * account, a COD remittance's courier fee) are posted with those documents in ACC1b, not here.
 */
final class ExpenseRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'expense';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $entry = $this->entries($organizationId)->where('e.id', $sourceId)
            ->first(['e.id', 'e.branch_id', 'e.type', 'e.number', 'e.amount', 'e.method', 'e.party', 'e.occurred_on', 'e.expense_category_id', 'c.name as category']);
        if ($entry === null) {
            return null;
        }

        $money = $this->support->moneyAccount($entry->method, 'expense', $entry->id);
        $description = trim($entry->category.' '.($entry->party ?? ''));
        $lines = new LineSet($entry->branch_id);
        if ($entry->type === 'income') {
            $lines->debit($money, (string) $entry->amount, SaleRule::label($entry->method))
                ->credit(SystemAccount::OTHER_INCOME, (string) $entry->amount, $description);
            $memo = "Income {$entry->number}";
        } else {
            $lines->debit(SystemAccount::expenseCategory($entry->expense_category_id), (string) $entry->amount, $description, accountName: $entry->category)
                ->credit($money, (string) $entry->amount, SaleRule::label($entry->method));
            $memo = "Expense {$entry->number}";
        }

        return $lines->draft($this->support->day($entry->occurred_on), $memo, $entry->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->entries($organizationId)
            ->where('e.occurred_on', '>=', $fromDate)
            ->select('e.id as source_id');
    }

    private function entries(string $organizationId): Builder
    {
        return DB::table('expenses as e')->join('expense_categories as c', 'c.id', '=', 'e.expense_category_id')
            ->where('e.organization_id', $organizationId)
            ->where('e.on_account', false)
            ->where('e.method', '!=', 'cash_on_delivery');
    }
}
