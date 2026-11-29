<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A voucher a manager issued for free (no money; no branch), dated on its local issue day:
 *   Dr promotional_vouchers / Cr gift_cards — the voucher's value
 * (Credit notes are issued as a return's refund and posted with the return.)
 */
final class GiftCardIssueRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'gift_card_issue';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $card = $this->vouchers($organizationId)->where('id', $sourceId)->first(['id', 'code_last4', 'initial_value', 'note', 'issued_at']);
        if ($card === null) {
            return null;
        }

        return (new LineSet(null))
            ->debit(SystemAccount::PROMOTIONAL_VOUCHERS, (string) $card->initial_value, $card->note)
            ->credit(SystemAccount::GIFT_CARDS, (string) $card->initial_value, "Voucher ••••{$card->code_last4}")
            ->draft($this->support->localDate($organizationId, $card->issued_at), "Voucher ••••{$card->code_last4} issued", null);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->vouchers($organizationId)
            ->where('issued_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->select('id as source_id');
    }

    private function vouchers(string $organizationId): Builder
    {
        return DB::table('gift_cards')->where('organization_id', $organizationId)->where('kind', 'voucher');
    }
}
