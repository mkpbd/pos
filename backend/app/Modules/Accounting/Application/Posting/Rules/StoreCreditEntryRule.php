<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1b: one store-credit ledger entry of a type (store_credit_entries, append-only), dated on
 * its local day, on the branch of the store it was taken at (none for a manual adjustment).
 * Entries written by sales, cancellations and returns are posted with those documents.
 */
abstract class StoreCreditEntryRule implements PostingRule
{
    public function __construct(protected readonly RuleSupport $support) {}

    /** The store_credit_entries.type this rule posts. */
    abstract protected function entryType(): string;

    abstract protected function memo(): string;

    /** The entry's lines (its amount is signed: + raised the balance). */
    abstract protected function lines(LineSet $lines, object $entry): void;

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $entry = $this->entries($organizationId)->where('e.id', $sourceId)
            ->first(['e.id', 'e.customer_id', 'e.amount', 'e.method', 'e.receipt_number', 'e.note', 'e.created_at', 's.branch_id']);
        if ($entry === null) {
            return null;
        }

        $lines = new LineSet($entry->branch_id);
        $this->lines($lines, $entry);

        return $lines->draft($this->support->localDate($organizationId, $entry->created_at), trim($this->memo().' '.($entry->receipt_number ?? '')), $entry->receipt_number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->entries($organizationId)
            ->where('e.created_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->select('e.id as source_id');
    }

    private function entries(string $organizationId): Builder
    {
        return DB::table('store_credit_entries as e')->leftJoin('stores as s', 's.id', '=', 'e.store_id')
            ->where('e.organization_id', $organizationId)->where('e.type', $this->entryType());
    }
}
