<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A posted goods receipt (the supplier's invoice), dated on its invoice date:
 *   Dr inventory — the landed value excluding VAT (discounted lines + landed charges)
 *   Dr vat_input — line VAT + charge VAT
 *   Cr payables — the payable total (party: the supplier)
 *   Cr payables — each charge billed by its own charge supplier, amount + VAT (party: that supplier)
 */
final class GoodsReceiptRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'goods_receipt';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        // SC5: a receipt awaiting inspection has posted nothing yet.
        $receipt = DB::table('goods_receipts')->where('organization_id', $organizationId)->where('id', $sourceId)->where('status', 'posted')
            ->first(['id', 'branch_id', 'number', 'supplier_id', 'invoice_date', 'tax_total', 'charges_tax_total', 'landed_total', 'payable_total']);
        if ($receipt === null) {
            return null;
        }
        $chargeSuppliers = DB::table('goods_receipt_charges')->where('goods_receipt_id', $receipt->id)->whereNotNull('charge_supplier_id')
            ->groupBy('charge_supplier_id')->orderBy('charge_supplier_id')
            ->selectRaw('charge_supplier_id, SUM(amount + tax_amount) as amount')->get();

        $lines = (new LineSet($receipt->branch_id))
            ->debit(SystemAccount::INVENTORY, (string) $receipt->landed_total, 'Goods received (landed cost)')
            ->debit(SystemAccount::VAT_INPUT, Decimal::add((string) $receipt->tax_total, (string) $receipt->charges_tax_total, 2), 'Input VAT')
            ->credit(SystemAccount::PAYABLES, (string) $receipt->payable_total, 'Supplier invoice', 'supplier', $receipt->supplier_id);
        foreach ($chargeSuppliers as $charge) {
            $lines->credit(SystemAccount::PAYABLES, (string) $charge->amount, 'Landed charges', 'supplier', $charge->charge_supplier_id);
        }

        return $lines->draft($this->support->day($receipt->invoice_date), "Goods receipt {$receipt->number}", $receipt->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('goods_receipts')->where('organization_id', $organizationId)->where('status', 'posted')
            ->where('invoice_date', '>=', $fromDate)
            // A receipt of free goods without VAT has nothing to post.
            ->where(fn (Builder $q) => $q->where('landed_total', '<>', 0)->orWhere('tax_total', '<>', 0)->orWhere('charges_tax_total', '<>', 0))
            ->select('id as source_id');
    }
}
