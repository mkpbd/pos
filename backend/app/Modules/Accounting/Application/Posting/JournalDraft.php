<?php

namespace App\Modules\Accounting\Application\Posting;

use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * What a PostingRule returns: an automatic journal for one source document.
 *
 * Either explicit balanced lines (kind "post"), or — via reversalOf() — "the exact reverse of
 * the journal posted for another source" (kind "reversal"): the poster copies that journal's
 * lines with debit and credit swapped and links it through reverses_journal_id. When the
 * reversed source was never posted (e.g. it predates posted_from) the reversal is skipped.
 */
final readonly class JournalDraft
{
    /**
     * @param  string  $date  the document's local day in the organization's timezone (Y-m-d)
     * @param  list<JournalLineDraft>  $lines
     */
    public function __construct(
        public string $date,
        public string $memo,
        public ?string $branchId,
        public ?string $sourceNumber,
        public array $lines,
        public string $kind = 'post',
        public ?string $reversesSourceType = null,
        public ?string $reversesSourceId = null,
    ) {}

    /** The exact reverse of the journal posted for ($sourceType, $sourceId), dated $date. */
    public static function reversalOf(string $sourceType, string $sourceId, string $date, string $memo, ?string $branchId = null, ?string $sourceNumber = null): self
    {
        return new self($date, $memo, $branchId, $sourceNumber, [], 'reversal', $sourceType, $sourceId);
    }

    public function isReversal(): bool
    {
        return $this->reversesSourceType !== null;
    }

    public function totalDebit(): string
    {
        return array_reduce($this->lines, fn (string $sum, JournalLineDraft $l) => Decimal::add($sum, $l->debit, 2), '0.00');
    }

    public function totalCredit(): string
    {
        return array_reduce($this->lines, fn (string $sum, JournalLineDraft $l) => Decimal::add($sum, $l->credit, 2), '0.00');
    }

    public function isBalanced(): bool
    {
        return Decimal::compare($this->totalDebit(), $this->totalCredit()) === 0;
    }
}
