<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A posted purchase return (against a receipt or direct), dated on its local day:
 *   Dr payables — the total credited by the supplier (party: the supplier)
 *   Cr inventory — the returned value excluding VAT;  Cr vat_input — its VAT
 */
final class PurchaseReturnRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'purchase_return';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $return = DB::table('purchase_returns')->where('organization_id', $organizationId)->where('id', $sourceId)
            ->first(['id', 'branch_id', 'number', 'supplier_id', 'subtotal', 'tax_total', 'total', 'created_at']);
        if ($return === null) {
            return null;
        }

        return (new LineSet($return->branch_id))
            ->debit(SystemAccount::PAYABLES, (string) $return->total, 'Goods returned to the supplier', 'supplier', $return->supplier_id)
            ->credit(SystemAccount::INVENTORY, (string) $return->subtotal, 'Goods returned')
            ->credit(SystemAccount::VAT_INPUT, (string) $return->tax_total, 'Input VAT reversed')
            ->draft($this->support->localDate($organizationId, $return->created_at), "Purchase return {$return->number}", $return->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('purchase_returns')->where('organization_id', $organizationId)
            ->where('created_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->where('total', '<>', 0)
            ->select('id as source_id');
    }
}
