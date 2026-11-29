<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1b: a delivered web order, dated on its local delivery day (revenue is recognised on
 * delivery, as in Reports / Mushak 6.2). Its stock left at placement; the cost is posted here,
 * one journal per order. Orders cannot be cancelled once delivered, so there is no cancellation
 * journal; its payments, refunds and returns are their own source types.
 *   Dr receivables — the order total (party: the customer; none for a guest order)
 *   Cr sales — goods excluding VAT;  Cr vat_output — the VAT
 *   Cr delivery_income — delivery charge + COD fee
 *   Dr cogs / Cr inventory — the stored cost of the goods
 */
final class WebOrderRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'web_order';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $order = DB::table('orders')->where('organization_id', $organizationId)->where('id', $sourceId)
            ->where('status', 'delivered')->whereNotNull('delivered_at')
            ->first(['id', 'branch_id', 'number', 'customer_id', 'total', 'tax_total', 'shipping_total', 'cod_fee', 'cost_total', 'delivered_at']);
        if ($order === null) {
            return null;
        }

        $delivery = Decimal::add((string) $order->shipping_total, (string) $order->cod_fee, 2);
        $goods = Decimal::sub(Decimal::sub((string) $order->total, (string) $order->tax_total, 2), $delivery, 2);

        return (new LineSet($order->branch_id))
            ->debit(SystemAccount::RECEIVABLES, (string) $order->total, 'Web order', $order->customer_id !== null ? 'customer' : null, $order->customer_id)
            ->credit(SystemAccount::SALES, $goods, 'Sales')
            ->credit(SystemAccount::VAT_OUTPUT, (string) $order->tax_total, 'Output VAT')
            ->credit(SystemAccount::DELIVERY_INCOME, $delivery, 'Delivery charge')
            ->debit(SystemAccount::COGS, (string) $order->cost_total, 'Cost of goods sold')
            ->credit(SystemAccount::INVENTORY, (string) $order->cost_total, 'Cost of goods sold')
            ->draft($this->support->localDate($organizationId, $order->delivered_at), "Web order {$order->number}", $order->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('orders')->where('organization_id', $organizationId)
            ->where('status', 'delivered')
            ->where('delivered_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->where(fn (Builder $q) => $q->where('total', '<>', 0)->orWhere('cost_total', '<>', 0))
            ->select('id as source_id');
    }
}
