<?php

namespace App\Modules\Accounting\Application\Posting;

use App\Modules\Shared\Domain\ValueObjects\Decimal;
use InvalidArgumentException;

/**
 * One line of a JournalDraft. The account is named by its system key (SystemAccount::*,
 * or "expense_category:<uuid>" — created under 6010 on first use, named $accountName).
 * Exactly one of debit / credit is positive; amounts are NUMERIC strings, 2 decimals.
 */
final readonly class JournalLineDraft
{
    public function __construct(
        public string $accountKey,
        public string $debit = '0.00',
        public string $credit = '0.00',
        public ?string $branchId = null,
        public ?string $description = null,
        public ?string $partyType = null,
        public ?string $partyId = null,
        public ?string $accountName = null,
    ) {
        if (Decimal::compare($debit, '0') < 0 || Decimal::compare($credit, '0') < 0) {
            throw new InvalidArgumentException('Journal line amounts cannot be negative.');
        }
        if ((Decimal::compare($debit, '0') > 0) === (Decimal::compare($credit, '0') > 0)) {
            throw new InvalidArgumentException('A journal line has either a debit or a credit.');
        }
        if ($partyType !== null && ! in_array($partyType, ['customer', 'supplier'], true)) {
            throw new InvalidArgumentException('Party type must be customer or supplier.');
        }
    }

    public static function debit(string $accountKey, string $amount, ?string $branchId = null, ?string $description = null, ?string $partyType = null, ?string $partyId = null, ?string $accountName = null): self
    {
        return new self($accountKey, Decimal::round($amount, 2), '0.00', $branchId, $description, $partyType, $partyId, $accountName);
    }

    public static function credit(string $accountKey, string $amount, ?string $branchId = null, ?string $description = null, ?string $partyType = null, ?string $partyId = null, ?string $accountName = null): self
    {
        return new self($accountKey, '0.00', Decimal::round($amount, 2), $branchId, $description, $partyType, $partyId, $accountName);
    }
}
