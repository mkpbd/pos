<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\JournalLineDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1b: a courier's COD remittance (E10a), dated on the day it was received:
 *   Dr the money account of the remittance method — the net received
 *   Dr courier_charges — the courier's fee (E10a books it as a "Courier fees" expense with
 *      method cash_on_delivery, which the expense rule leaves out — posted here, once)
 *   Cr receivables — per order, what the courier collected (party: the order's customer, on
 *      the order's branch)
 * The orders' `cash_on_delivery` ledger entries are this remittance, so web_order_payment skips
 * them. Money and fee are on the branch of the first order (by id), where the fee expense is.
 * Collected-but-not-remitted cash stays on receivables: the module records no separate
 * "collected by courier" event, so courier_receivables is not used.
 */
final class CodRemittanceRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'cod_remittance';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $remittance = DB::table('cod_remittances')->where('organization_id', $organizationId)->where('id', $sourceId)
            ->first(['id', 'number', 'method', 'net_amount', 'fee_amount', 'received_at']);
        if ($remittance === null) {
            return null;
        }
        // WD1: a deleted order's line stays (number and amount) without its branch or customer.
        $orders = DB::table('cod_remittance_lines as l')->leftJoin('orders as o', 'o.id', '=', 'l.order_id')
            ->where('l.remittance_id', $remittance->id)->orderBy('l.order_id')->orderBy('l.order_number')
            ->get(['o.branch_id', 'o.customer_id', 'l.order_number as number', 'l.amount']);
        if ($orders->isEmpty()) {
            return null;
        }
        $branchId = $orders->firstWhere('branch_id', '!==', null)?->branch_id;

        $lines = [];
        if (! Decimal::isZero((string) $remittance->net_amount)) {
            $lines[] = JournalLineDraft::debit($this->support->moneyAccount($remittance->method, 'cod_remittance', $remittance->id), (string) $remittance->net_amount, $branchId, 'COD remittance '.SaleRule::label($remittance->method));
        }
        if (! Decimal::isZero((string) $remittance->fee_amount)) {
            $lines[] = JournalLineDraft::debit(SystemAccount::COURIER_CHARGES, (string) $remittance->fee_amount, $branchId, 'Courier fee');
        }
        foreach ($orders as $order) {
            $lines[] = JournalLineDraft::credit(SystemAccount::RECEIVABLES, (string) $order->amount, $order->branch_id ?? $branchId, "Web order {$order->number}", $order->customer_id !== null ? 'customer' : null, $order->customer_id);
        }

        return new JournalDraft($this->support->day($remittance->received_at), "COD remittance {$remittance->number}", $branchId, $remittance->number, $lines);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('cod_remittances')->where('organization_id', $organizationId)
            ->where('received_at', '>=', $fromDate)
            ->select('id as source_id');
    }
}
