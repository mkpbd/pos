<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1b: a web order return, posted when it is refunded (its final step, `refunded_at` — as in
 * Reports), on the order's branch. The money paid back is its own web_order_refund journal.
 *   Dr sales_returns — the returned goods excluding VAT;  Dr vat_output — their VAT
 *   Dr delivery_income — the delivery fee refunded
 *   Cr receivables — the refund amount (party: the customer)
 *   Dr inventory / Cr cogs — the cost of the restocked lines (written-off lines bring nothing back)
 */
final class WebOrderReturnRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'web_order_return';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $return = DB::table('order_returns as r')->join('orders as o', 'o.id', '=', 'r.order_id')
            ->where('r.organization_id', $organizationId)->where('r.id', $sourceId)->where('r.status', 'refunded')->whereNotNull('r.refunded_at')
            ->first(['r.id', 'r.number', 'o.branch_id', 'o.customer_id', 'r.items_amount', 'r.shipping_refund', 'r.refund_amount', 'r.refunded_at']);
        if ($return === null) {
            return null;
        }
        $totals = DB::table('order_return_lines')->where('return_id', $return->id)
            ->selectRaw('COALESCE(SUM(tax_amount), 0) as tax, COALESCE(SUM(CASE WHEN restock THEN cost_total ELSE 0 END), 0) as restocked')->first();
        $party = $return->customer_id !== null ? 'customer' : null;

        return (new LineSet($return->branch_id))
            ->debit(SystemAccount::SALES_RETURNS, Decimal::sub((string) $return->items_amount, (string) $totals->tax, 2), 'Sales returns')
            ->debit(SystemAccount::VAT_OUTPUT, (string) $totals->tax, 'Output VAT reversed')
            ->debit(SystemAccount::DELIVERY_INCOME, (string) $return->shipping_refund, 'Delivery charge refunded')
            ->credit(SystemAccount::RECEIVABLES, (string) $return->refund_amount, 'Credited to the customer', $party, $return->customer_id)
            ->debit(SystemAccount::INVENTORY, (string) $totals->restocked, 'Restocked at cost')
            ->credit(SystemAccount::COGS, (string) $totals->restocked, 'Restocked at cost')
            ->draft($this->support->localDate($organizationId, $return->refunded_at), "Web order return {$return->number}", $return->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('order_returns')->where('organization_id', $organizationId)
            ->where('status', 'refunded')
            ->where('refunded_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            // An all-zero return (nothing refunded, nothing restocked at a cost) has nothing to post.
            ->where(fn (Builder $q) => $q->where('refund_amount', '<>', 0)
                ->orWhereExists(fn (Builder $l) => $l->selectRaw('1')->from('order_return_lines as l')
                    ->whereColumn('l.return_id', 'order_returns.id')->where('l.restock', true)->where('l.cost_total', '<>', 0)))
            ->select('id as source_id');
    }
}
