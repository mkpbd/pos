<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A voided document (the row stays, marked void): the exact reverse of the document's own
 * journal (kind reversal), dated on the local void day. AutomaticPosting posts the document
 * first when its job has not run yet; a document that is never posted (dated before the
 * posting window) has nothing to reverse, so its void is no candidate either.
 */
abstract class VoidRule implements PostingRule
{
    public function __construct(protected readonly RuleSupport $support) {}

    /** The voided document's table (with id, organization_id, branch_id, number, voided_at). */
    abstract protected function table(): string;

    /** The document's own (date) column its journal is dated on. */
    abstract protected function dateColumn(): string;

    /** Where the posting window starts in that column (an instant for a timestamp column). */
    protected function datedFrom(string $organizationId, string $fromDate): string
    {
        return $fromDate;
    }

    /** The source type of the document's own journal. */
    abstract protected function reverses(): string;

    abstract protected function label(): string;

    public function sourceType(): string
    {
        return $this->reverses().'_void';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $document = $this->documents($organizationId)->where('id', $sourceId)->whereNotNull('voided_at')
            ->first(['id', 'branch_id', 'number', 'voided_at']);
        if ($document === null) {
            return null;
        }

        return JournalDraft::reversalOf($this->reverses(), $document->id, $this->support->localDate($organizationId, $document->voided_at), "Void of {$this->label()} {$document->number}", $document->branch_id, $document->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        $table = $this->table();

        return $this->documents($organizationId)
            ->where("{$table}.voided_at", '>=', $this->support->dayStart($organizationId, $fromDate))
            // Only voids of documents that are (or will be) posted: dated in the window, or posted already.
            ->where(fn (Builder $q) => $q->where("{$table}.{$this->dateColumn()}", '>=', $this->datedFrom($organizationId, $fromDate))
                ->orWhereExists(fn (Builder $j) => $j->selectRaw('1')->from('journals')
                    ->whereColumn('journals.organization_id', "{$table}.organization_id")
                    ->where('journals.source_type', $this->reverses())
                    ->whereColumn('journals.source_id', "{$table}.id")
                    ->where('journals.kind', 'post')))
            ->select("{$table}.id as source_id");
    }

    protected function documents(string $organizationId): Builder
    {
        return DB::table($this->table())->where($this->table().'.organization_id', $organizationId);
    }
}
