<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A gift card sold at the till (receipt GCS-…; not a sale: no VAT, no stock), dated on its
 * local issue day, on the branch its money went through:
 *   Dr each payment method's money account / Cr gift_cards — the card's value
 */
final class GiftCardSaleRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'gift_card_sale';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $card = $this->cards($organizationId)->where('id', $sourceId)
            ->first(['id', 'code_last4', 'initial_value', 'sale_receipt_number', 'issued_at']);
        if ($card === null) {
            return null;
        }

        $payments = DB::table('payments')->where('organization_id', $organizationId)
            ->where('source_type', 'gift_card_sale')->where('source_id', $card->id)
            ->groupBy('branch_id', 'method')->orderBy('method')
            ->selectRaw('branch_id, method, SUM(amount) as amount')->get();

        $lines = new LineSet($payments->first()?->branch_id);
        foreach ($payments as $payment) {
            $lines->debit($this->support->moneyAccount($payment->method, 'gift_card_sale', $card->id), (string) $payment->amount, SaleRule::label($payment->method));
        }
        $lines->credit(SystemAccount::GIFT_CARDS, (string) $card->initial_value, "Gift card ••••{$card->code_last4}");

        return $lines->draft($this->support->localDate($organizationId, $card->issued_at), "Gift card sale {$card->sale_receipt_number}", $card->sale_receipt_number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->cards($organizationId)
            ->where('issued_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->select('id as source_id');
    }

    private function cards(string $organizationId): Builder
    {
        return DB::table('gift_cards')->where('organization_id', $organizationId)
            ->where('kind', 'gift_card')->whereNotNull('sale_receipt_number');
    }
}
