<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Money a supplier gave back, dated on its received-on day (a void is its own reversal journal):
 *   Dr the money account of the method / Cr payables (party: the supplier)
 */
final class SupplierRefundRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'supplier_refund';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $refund = DB::table('supplier_refunds')->where('organization_id', $organizationId)->where('id', $sourceId)
            ->first(['id', 'branch_id', 'number', 'supplier_id', 'amount', 'method', 'received_on']);
        if ($refund === null) {
            return null;
        }

        return (new LineSet($refund->branch_id))
            ->debit($this->support->moneyAccount($refund->method, 'supplier_refund', $refund->id), (string) $refund->amount, SaleRule::label($refund->method))
            ->credit(SystemAccount::PAYABLES, (string) $refund->amount, 'Refund from the supplier', 'supplier', $refund->supplier_id)
            ->draft($this->support->day($refund->received_on), "Supplier refund {$refund->number}", $refund->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('supplier_refunds')->where('organization_id', $organizationId)
            ->where('received_on', '>=', $fromDate)
            ->select('id as source_id');
    }
}
