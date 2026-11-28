<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\JournalLineDraft;
use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * ACC1 §3: collects a rule's journal lines (all on the document's branch). Zero amounts are
 * skipped and a negative amount goes on the other side, so a rule can pass stored figures as
 * they are.
 */
final class LineSet
{
    /** @var list<JournalLineDraft> */
    private array $lines = [];

    public function __construct(private readonly ?string $branchId) {}

    public function debit(string $accountKey, string $amount, ?string $description = null, ?string $partyType = null, ?string $partyId = null, ?string $accountName = null): self
    {
        return $this->add(true, $accountKey, $amount, $description, $partyType, $partyId, $accountName);
    }

    public function credit(string $accountKey, string $amount, ?string $description = null, ?string $partyType = null, ?string $partyId = null, ?string $accountName = null): self
    {
        return $this->add(false, $accountKey, $amount, $description, $partyType, $partyId, $accountName);
    }

    /**
     * The journal, or null when every amount was zero. (AutomaticPosting puts a rounding
     * difference of at most 0.05 on suspense and refuses anything larger.)
     */
    public function draft(string $date, string $memo, ?string $sourceNumber): ?JournalDraft
    {
        return $this->lines === [] ? null : new JournalDraft($date, $memo, $this->branchId, $sourceNumber, $this->lines);
    }

    private function add(bool $debit, string $accountKey, string $amount, ?string $description, ?string $partyType, ?string $partyId, ?string $accountName): self
    {
        $amount = Decimal::round($amount, 2);
        if (Decimal::isZero($amount)) {
            return $this;
        }
        if (Decimal::isNegative($amount)) {
            $debit = ! $debit;
            $amount = Decimal::negate($amount, 2);
        }
        $this->lines[] = $debit
            ? JournalLineDraft::debit($accountKey, $amount, $this->branchId, $description, $partyType, $partyId, $accountName)
            : JournalLineDraft::credit($accountKey, $amount, $this->branchId, $description, $partyType, $partyId, $accountName);

        return $this;
    }
}
