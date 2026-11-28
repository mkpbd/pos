<?php

namespace App\Modules\Accounting\Application\Posting;

use Illuminate\Database\Query\Builder;

/**
 * ACC1 §3: turns one kind of source document into journal lines. One class per source type in
 * Application/Posting/Rules (discovered automatically into PostingRules).
 *
 * Rules only read other modules' tables (the way Reports does) and never write them.
 */
interface PostingRule
{
    /** The source type this rule posts, e.g. "sale" (max 40 chars). */
    public function sourceType(): string;

    /**
     * The journal for the source document, or null when there is nothing to post
     * (document missing, not final, or all-zero). The lines must balance; amounts are
     * NUMERIC strings with 2 decimals. Return JournalDraft::reversalOf(...) for a
     * source that cancels another source's journal (e.g. sale_cancellation).
     */
    public function build(string $organizationId, string $sourceId): ?JournalDraft;

    /**
     * Source documents of the organization this rule would post, dated on or after $fromDate
     * (Y-m-d, the organization's local day). Select exactly one column aliased "source_id"
     * (uuid). The poster removes the ones that already have a journal; used by
     * `accounting:post`, re-post and the unposted counts.
     */
    public function candidates(string $organizationId, string $fromDate): Builder;
}
