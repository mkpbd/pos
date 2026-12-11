<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A completed sale return, dated on its local approval day:
 *   Dr sales_returns — the returned value excluding VAT;  Dr vat_output — its VAT
 *   Cr receivables — the part credited against what the customer owed (party: the customer)
 *   Cr each refund method's account (money; store credit / gift cards are liabilities;
 *      loyalty points back on sales; exchange on exchange_clearing)
 *   Dr inventory / Cr cogs — the cost of the restocked lines (written-off lines bring nothing back)
 */
final class SaleReturnRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'sale_return';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $return = DB::table('sale_returns as r')->join('sales as s', 's.id', '=', 'r.sale_id')
            ->where('r.organization_id', $organizationId)->where('r.id', $sourceId)->where('r.status', 'completed')
            ->first(['r.id', 'r.branch_id', 'r.number', 's.customer_id', 'r.subtotal', 'r.tax_total', 'r.credited_total', 'r.decided_at']);
        if ($return === null || $return->decided_at === null) {
            return null;
        }

        $refunds = DB::table('sale_return_refunds')->where('sale_return_id', $return->id)
            ->groupBy('method', 'wallet')->orderBy('method')->orderBy('wallet')
            ->selectRaw('method, wallet, SUM(amount) as amount')->get();
        $restocked = (string) (DB::table('sale_return_lines')->where('sale_return_id', $return->id)->where('restock', true)->sum('cost_total') ?? '0');
        $party = $return->customer_id !== null ? 'customer' : null;

        $lines = (new LineSet($return->branch_id))
            ->debit(SystemAccount::SALES_RETURNS, (string) $return->subtotal, 'Sales returns')
            ->debit(SystemAccount::VAT_OUTPUT, (string) $return->tax_total, 'Output VAT reversed')
            ->credit(SystemAccount::RECEIVABLES, (string) $return->credited_total, 'Credited against the amount due', $party, $return->customer_id);
        foreach ($refunds as $refund) {
            $account = $this->support->tenderAccount($refund->method, 'sale_return', $return->id, $refund->wallet);
            $customer = $account === SystemAccount::STORE_CREDIT && $party !== null;
            $lines->credit($account, (string) $refund->amount, 'Refund: '.SaleRule::label($refund->method, $refund->wallet), $customer ? $party : null, $customer ? $return->customer_id : null);
        }
        $lines->debit(SystemAccount::INVENTORY, $restocked, 'Restocked at cost')
            ->credit(SystemAccount::COGS, $restocked, 'Restocked at cost');

        return $lines->draft($this->support->localDate($organizationId, $return->decided_at), "Sale return {$return->number}", $return->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('sale_returns')->where('organization_id', $organizationId)
            ->where('status', 'completed')
            ->where('decided_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            // An all-zero return (nothing charged, nothing restocked at a cost) has nothing to post.
            ->where(fn (Builder $q) => $q->where('total', '<>', 0)
                ->orWhereExists(fn (Builder $l) => $l->selectRaw('1')->from('sale_return_lines as l')
                    ->whereColumn('l.sale_return_id', 'sale_returns.id')->where('l.restock', true)->where('l.cost_total', '<>', 0)))
            ->select('id as source_id');
    }
}
