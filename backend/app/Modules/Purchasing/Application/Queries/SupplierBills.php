<?php

namespace App\Modules\Purchasing\Application\Queries;

use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * SC4a: the documents behind a supplier's balance, as bills (debits) and credits, with what
 * `supplier_allocations` says is settled. The same documents and amounts as SupplierAccount
 * (whose balance this never changes):
 *
 *  debits  goods_receipt (payable total), receipt_charge (amount + tax, billed by the charge
 *          supplier), landed_cost_voucher (posted), refund (not voided), opening_balance (> 0);
 *  credits payment (not voided), purchase_return, opening_balance (< 0, an opening advance).
 *
 * Due dates: the receipt's `due_date` (invoice date + supplier terms when empty); charges and
 * vouchers their date + the charge supplier's terms; a refund its day; the opening balance the
 * supplier's created day (organization-local). Plain SQL over the module's tables (and the
 * suppliers' terms / opening balance), always for one organization — usable without a tenant
 * context (the SC4a backfill migration). PostgreSQL only.
 */
class SupplierBills
{
    public const DEBIT_TYPES = ['goods_receipt', 'receipt_charge', 'landed_cost_voucher', 'opening_balance', 'refund'];

    public const CREDIT_TYPES = ['payment', 'purchase_return', 'opening_balance'];

    /**
     * Bills with `paid` (allocated to them) and `open` (amount − paid). Columns: type, id (null
     * for the opening balance), supplier_id, branch_id (null for the opening balance), number,
     * reference, receipt_id (the receipt of a goods_receipt / receipt_charge), date, due_date,
     * amount, sort_at, paid, open. Unordered.
     */
    public function debits(string $organizationId, string $timezone): Builder
    {
        $documents = <<<'SQL'
            (SELECT 'goods_receipt' AS type, r.id, r.supplier_id, r.branch_id, r.number, r.supplier_invoice_number AS reference,
                    r.id AS receipt_id, r.invoice_date AS date, COALESCE(r.due_date, r.invoice_date + s.payment_terms_days) AS due_date,
                    r.payable_total AS amount, r.created_at AS sort_at
               FROM goods_receipts r JOIN suppliers s ON s.id = r.supplier_id
              WHERE r.organization_id = ? AND r.status = 'posted'
             UNION ALL
             SELECT 'receipt_charge', c.id, c.charge_supplier_id, r.branch_id, r.number, c.type, r.id, r.invoice_date,
                    r.invoice_date + s.payment_terms_days, c.amount + c.tax_amount, c.created_at
               FROM goods_receipt_charges c
               JOIN goods_receipts r ON r.id = c.goods_receipt_id
               JOIN suppliers s ON s.id = c.charge_supplier_id
              WHERE c.organization_id = ? AND c.charge_supplier_id IS NOT NULL AND r.status = 'posted'
             UNION ALL
             SELECT 'landed_cost_voucher', v.id, v.charge_supplier_id, v.branch_id, v.number, v.reference, NULL, v.voucher_date,
                    v.voucher_date + s.payment_terms_days, v.total, v.posted_at
               FROM landed_cost_vouchers v JOIN suppliers s ON s.id = v.charge_supplier_id
              WHERE v.organization_id = ? AND v.status = 'posted'
             UNION ALL
             SELECT 'refund', sr.id, sr.supplier_id, sr.branch_id, sr.number, sr.reference, NULL, sr.received_on, sr.received_on,
                    sr.amount, sr.created_at
               FROM supplier_refunds sr
              WHERE sr.organization_id = ? AND sr.voided_at IS NULL
             UNION ALL
             SELECT 'opening_balance', NULL, s.id, NULL, 'Opening balance', NULL, NULL, (s.created_at AT TIME ZONE ?)::date,
                    (s.created_at AT TIME ZONE ?)::date, s.opening_balance, s.created_at
               FROM suppliers s
              WHERE s.organization_id = ? AND s.opening_balance > 0) AS d
            SQL;

        $inner = DB::query()->fromRaw($documents, [$organizationId, $organizationId, $organizationId, $organizationId, $timezone, $timezone, $organizationId])
            ->leftJoinSub($this->sums($organizationId, 'debit'), 'al', function ($join) {
                $join->on('al.side_type', '=', 'd.type')->whereRaw('al.doc_key = COALESCE(d.id, d.supplier_id)');
            })
            ->selectRaw('d.*, COALESCE(al.allocated, 0) AS paid, d.amount - COALESCE(al.allocated, 0) AS open');

        return DB::query()->fromSub($inner, 'b');
    }

    /**
     * Credits with `allocated` and `unallocated`. Columns: type, id (null for the opening
     * balance), supplier_id, branch_id, number, reference, date, amount, sort_at, allocated,
     * unallocated. Unordered.
     */
    public function credits(string $organizationId, string $timezone): Builder
    {
        $documents = <<<'SQL'
            (SELECT 'payment' AS type, p.id, p.supplier_id, p.branch_id, p.number, p.reference, p.paid_on AS date, p.amount,
                    p.created_at AS sort_at
               FROM supplier_payments p
              WHERE p.organization_id = ? AND p.voided_at IS NULL
             UNION ALL
             SELECT 'purchase_return', pr.id, pr.supplier_id, pr.branch_id, pr.number, pr.reason, (pr.created_at AT TIME ZONE ?)::date,
                    pr.total, pr.created_at
               FROM purchase_returns pr
              WHERE pr.organization_id = ? AND pr.total > 0
             UNION ALL
             SELECT 'opening_balance', NULL, s.id, NULL, 'Opening balance', NULL, (s.created_at AT TIME ZONE ?)::date,
                    -s.opening_balance, s.created_at
               FROM suppliers s
              WHERE s.organization_id = ? AND s.opening_balance < 0) AS c
            SQL;

        $inner = DB::query()->fromRaw($documents, [$organizationId, $timezone, $organizationId, $timezone, $organizationId])
            ->leftJoinSub($this->sums($organizationId, 'credit'), 'al', function ($join) {
                $join->on('al.side_type', '=', 'c.type')->whereRaw('al.doc_key = COALESCE(c.id, c.supplier_id)');
            })
            ->selectRaw('c.*, COALESCE(al.allocated, 0) AS allocated, c.amount - COALESCE(al.allocated, 0) AS unallocated');

        return DB::query()->fromSub($inner, 'k');
    }

    /** Oldest due date first (the order bills are settled in). */
    public static function dueOrder(Builder $bills): Builder
    {
        return $bills->orderBy('due_date')->orderBy('date')->orderBy('sort_at')->orderBy('number')->orderBy('id');
    }

    /** Oldest credit first. */
    public static function creditOrder(Builder $credits): Builder
    {
        return $credits->orderBy('date')->orderBy('sort_at')->orderBy('number')->orderBy('id');
    }

    /** open | partly_paid | paid */
    public static function status(string $amount, string $paid): string
    {
        return match (true) {
            Decimal::compare($amount, $paid) <= 0 => 'paid',
            Decimal::compare($paid, '0') > 0 => 'partly_paid',
            default => 'open',
        };
    }

    private function sums(string $organizationId, string $side): Builder
    {
        return DB::table('supplier_allocations')
            ->where('organization_id', $organizationId)
            ->groupBy("{$side}_type")->groupByRaw("COALESCE({$side}_id, supplier_id)")
            ->selectRaw("{$side}_type AS side_type, COALESCE({$side}_id, supplier_id) AS doc_key, SUM(amount) AS allocated");
    }
}
