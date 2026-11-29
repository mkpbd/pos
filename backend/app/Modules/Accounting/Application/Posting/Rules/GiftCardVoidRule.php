<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A voided gift card, voucher or credit note: StoredValue writes its remaining balance off
 * with a `void` entry (the card can no longer be spent). Dated on the local void day, no branch:
 *   Dr gift_cards — the balance written off
 *   Cr promotional_vouchers for a free voucher (the promotion is undone), else
 *   Cr other_income (breakage of a card or credit note that was paid for)
 * Nothing when the card was voided with no balance left.
 */
final class GiftCardVoidRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'gift_card_void';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $card = $this->voids($organizationId)->where('c.id', $sourceId)
            ->first(['c.id', 'c.kind', 'c.code_last4', 'c.voided_at', 'e.amount']);
        if ($card === null || $card->voided_at === null) {
            return null;
        }

        $writtenOff = Decimal::negate((string) $card->amount, 2);
        $voucher = $card->kind === 'voucher';

        return (new LineSet(null))
            ->debit(SystemAccount::GIFT_CARDS, $writtenOff, "••••{$card->code_last4} written off")
            ->credit($voucher ? SystemAccount::PROMOTIONAL_VOUCHERS : SystemAccount::OTHER_INCOME, $writtenOff, $voucher ? 'Voucher voided' : 'Gift card breakage')
            ->draft($this->support->localDate($organizationId, $card->voided_at), "Void of ••••{$card->code_last4}", null);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->voids($organizationId)
            ->where('c.voided_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->where('e.amount', '<>', 0)
            ->select('c.id as source_id');
    }

    private function voids(string $organizationId): Builder
    {
        return DB::table('gift_cards as c')->join('gift_card_entries as e', fn ($j) => $j->on('e.gift_card_id', '=', 'c.id')->where('e.type', 'void'))
            ->where('c.organization_id', $organizationId)->where('c.status', 'void');
    }
}
