<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1b: a posted landed cost voucher (SC3), dated on its voucher date:
 *   Dr inventory — the share of the charges on stock still on hand (it revalued that stock)
 *   Dr the "Landed cost on sold stock" expense account — the share on stock already gone (the
 *      on-account expense SC3 books for it, which the expense rule leaves out)
 *   Dr vat_input — the charges' VAT
 *   Cr payables — the voucher total (party: the charge supplier)
 */
final class LandedCostVoucherRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'landed_cost_voucher';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $voucher = DB::table('landed_cost_vouchers as v')->leftJoin('expenses as e', 'e.id', '=', 'v.expense_id')
            ->leftJoin('expense_categories as c', 'c.id', '=', 'e.expense_category_id')
            ->where('v.organization_id', $organizationId)->where('v.id', $sourceId)->where('v.status', 'posted')
            ->first(['v.id', 'v.branch_id', 'v.number', 'v.voucher_date', 'v.charge_supplier_id', 'v.tax_total', 'v.total', 'v.on_hand_total', 'v.consumed_total', 'e.expense_category_id', 'c.name as category']);
        if ($voucher === null) {
            return null;
        }

        $lines = (new LineSet($voucher->branch_id))
            ->debit(SystemAccount::INVENTORY, (string) ($voucher->on_hand_total ?? '0'), 'Landed cost on stock on hand');
        if ($voucher->expense_category_id !== null) {
            $lines->debit(SystemAccount::expenseCategory($voucher->expense_category_id), (string) ($voucher->consumed_total ?? '0'), 'Landed cost on sold stock', accountName: $voucher->category);
        }

        return $lines->debit(SystemAccount::VAT_INPUT, (string) $voucher->tax_total, 'Input VAT')
            ->credit(SystemAccount::PAYABLES, (string) $voucher->total, 'Landed cost voucher', 'supplier', $voucher->charge_supplier_id)
            ->draft($this->support->day($voucher->voucher_date), "Landed cost voucher {$voucher->number}", $voucher->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('landed_cost_vouchers')->where('organization_id', $organizationId)
            ->where('status', 'posted')
            ->where('voucher_date', '>=', $fromDate)
            ->select('id as source_id');
    }
}
