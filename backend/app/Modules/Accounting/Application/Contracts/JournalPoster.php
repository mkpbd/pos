<?php

namespace App\Modules\Accounting\Application\Contracts;

/**
 * ACC1: the one call a source module makes when one of its documents becomes final.
 *
 * Safe inside the source's transaction: the posting job is dispatched only after the
 * transaction commits (a rolled-back document posts nothing), runs on the queue with
 * retries, and a posting failure never touches the source document. Does nothing when
 * the organization has turned posting off. The organization is the current tenant.
 */
interface JournalPoster
{
    /**
     * @param  string  $sourceType  a registered posting rule's type, e.g. "sale", "goods_receipt"
     * @param  string  $sourceId  the source document's uuid
     */
    public function queue(string $sourceType, string $sourceId): void;
}
