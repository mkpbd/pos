<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\MobileWallet;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A till sale, dated on its local sale day (a later cancellation is its own reversal journal):
 *   Dr each tender's account (cash net of change, card, mobile, store credit, gift cards;
 *      loyalty points on sales — a discount; exchange on exchange_clearing)
 *   Loyalty points earned accrue nothing: their redemption already reduces sales.
 *   Dr receivables — the due part (party: the customer)
 *   Cr sales — the total excluding VAT;  Cr vat_output — the VAT
 *   Dr cogs / Cr inventory — the stored cost total
 */
final class SaleRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'sale';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $sale = DB::table('sales')->where('organization_id', $organizationId)->where('id', $sourceId)
            ->first(['id', 'branch_id', 'number', 'customer_id', 'total', 'rounding_total', 'tax_total', 'due_total', 'cost_total', 'sold_at']);
        if ($sale === null) {
            return null;
        }

        $tenders = DB::table('sale_payments')->where('sale_id', $sale->id)->where('kind', 'payment')
            ->groupBy('method', 'wallet')->orderBy('method')->orderBy('wallet')
            ->selectRaw('method, wallet, SUM(amount) as amount')->get();

        $lines = new LineSet($sale->branch_id);
        foreach ($tenders as $tender) {
            $account = $this->support->tenderAccount($tender->method, 'sale', $sale->id, $tender->wallet);
            $customer = $account === SystemAccount::STORE_CREDIT && $sale->customer_id !== null;
            $lines->debit($account, (string) $tender->amount, self::label($tender->method, $tender->wallet), $customer ? 'customer' : null, $customer ? $sale->customer_id : null);
        }
        // TM1: the cash rounding — the customer paid a little more (credit) or less (debit) than the total.
        $rounding = (string) ($sale->rounding_total ?? '0.00');
        if (Decimal::isNegative($rounding)) {
            $lines->debit(SystemAccount::ROUNDING, Decimal::negate($rounding, 2), 'Cash rounding');
        } else {
            $lines->credit(SystemAccount::ROUNDING, $rounding, 'Cash rounding');
        }
        $lines->debit(SystemAccount::RECEIVABLES, (string) $sale->due_total, 'Due', $sale->customer_id !== null ? 'customer' : null, $sale->customer_id)
            ->credit(SystemAccount::SALES, Decimal::sub((string) $sale->total, (string) $sale->tax_total, 2), 'Sales')
            ->credit(SystemAccount::VAT_OUTPUT, (string) $sale->tax_total, 'Output VAT')
            ->debit(SystemAccount::COGS, (string) $sale->cost_total, 'Cost of goods sold')
            ->credit(SystemAccount::INVENTORY, (string) $sale->cost_total, 'Cost of goods sold');

        return $lines->draft($this->support->localDate($organizationId, $sale->sold_at), "Sale {$sale->number}", $sale->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('sales')->where('organization_id', $organizationId)
            ->where('sold_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            // An all-zero sale has nothing to post.
            ->where(fn (Builder $q) => $q->where('total', '<>', 0)->orWhere('cost_total', '<>', 0))
            ->select('id as source_id');
    }

    /** The line description of a tender / refund method (WAL1: a mobile payment's wallet, e.g. "bKash"). */
    public static function label(string $method, ?string $wallet = null): string
    {
        if ($method === 'mobile_banking' && ($w = MobileWallet::tryFrom((string) $wallet)) !== null) {
            return $w->label();
        }

        return match ($method) {
            'cash' => 'Cash',
            'card' => 'Card',
            'mobile_banking' => 'Mobile banking',
            'bank_transfer' => 'Bank transfer',
            'store_credit' => 'Store credit',
            'gift_card' => 'Gift card',
            'loyalty_points' => 'Loyalty points',
            'exchange' => 'Exchange',
            'layaway' => 'Layaway deposit',
            default => ucfirst(str_replace('_', ' ', $method)),
        };
    }
}
