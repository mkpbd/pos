<?php

namespace App\Modules\Reports\Application\Reports;

use App\Modules\Reports\Application\Contracts\Report;
use App\Modules\Reports\Application\ReportContext;
use App\Modules\Reports\Application\ReportResult;
use App\Modules\Reports\Application\ReportRunner;
use App\Modules\Reports\Application\Support\Sql;
use App\Modules\Reports\Domain\ReportColumn;
use App\Modules\Reports\Domain\ReportDefinition;
use App\Modules\Reports\Domain\ReportGroup;
use App\Modules\Reports\Domain\ReportParam;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * SC4b: goods receipt lines received against a purchase order line at a price other than the
 * ordered one — one row per line, paged in SQL, by the receipt's `invoice_date`.
 *   ordered    = the PO line's net unit cost snapshot (`ordered_unit_cost`)
 *   received   = receipt unit cost × (100 − line discount %) / 100 (before the bill discount)
 *   variance % = the stored `price_variance_percent`
 *   extra cost = (received − ordered) × quantity invoiced, rounded to 2 decimals (negative when
 *                the supplier charged less)
 *   approved by = who approved the receipt's prices above the tolerance.
 * "Only over tolerance" keeps lines above the organization's current price tolerance (default
 * 2 %). Lines posted before SC4b have no variance and are not listed. Cost-sensitive.
 */
class PurchasePriceVarianceReport implements Report
{
    private const DEFAULT_TOLERANCE = '2';

    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'purchase_price_variance',
            title: 'Purchase price variance',
            description: 'Goods received at a price different from the purchase order, with the extra cost and who approved it.',
            group: ReportGroup::Purchasing,
            permission: 'reports.view',
            params: [
                ReportParam::dateFrom(), ReportParam::dateTo(), ReportParam::branch(),
                ReportParam::boolean('only_over_tolerance', 'Only over tolerance', false),
            ],
            columns: [
                ReportColumn::date('date', 'Date'),
                ReportColumn::text('receipt_number', 'Receipt', sortable: false),
                ReportColumn::text('supplier_name', 'Supplier', sortable: false),
                ReportColumn::text('product', 'Product', sortable: false),
                ReportColumn::money('ordered', 'Ordered unit cost', costSensitive: true)->notSortable(),
                ReportColumn::money('received', 'Received unit cost', costSensitive: true)->notSortable(),
                ReportColumn::percent('variance_percent', 'Variance %'),
                ReportColumn::quantity('quantity', 'Quantity')->notSortable(),
                ReportColumn::money('extra_cost', 'Extra cost', costSensitive: true),
                ReportColumn::text('approved_by', 'Approved by', sortable: false),
            ],
            defaultSort: '-date',
        );
    }

    public function run(ReportContext $context): ReportResult
    {
        $totals = $this->lines($context)->selectRaw('SUM(x.quantity) as quantity, SUM(x.extra_cost) as extra_cost')->first();

        return ReportResult::query(
            $this->lines($context)->select('x.*'),
            fn (Collection $rows) => $rows->map(fn ($l) => [
                'id' => $l->id,
                'date' => $l->date,
                'receipt_number' => $l->number,
                'goods_receipt_id' => $l->goods_receipt_id,
                // The report page links a column through its `<column>_type` / `<column>_id` pair.
                'receipt_number_type' => 'goods_receipt',
                'receipt_number_id' => $l->goods_receipt_id,
                'supplier_name' => $l->supplier_name,
                'product' => $l->variant_name !== null && $l->variant_name !== '' ? $l->product_name.' — '.$l->variant_name : $l->product_name,
                'ordered' => Decimal::round(Sql::plain($l->ordered), 4),
                'received' => Decimal::round(Sql::plain($l->received), 4),
                'variance_percent' => Decimal::round(Sql::plain($l->variance_percent), 2),
                'quantity' => Sql::quantity($l->quantity),
                'extra_cost' => Sql::money($l->extra_cost),
                'approved_by' => $l->approved_by,
            ])->values()->all(),
            ['date' => 'x.date', 'variance_percent' => 'x.variance_percent', 'extra_cost' => 'x.extra_cost', ReportRunner::TIEBREAK => 'x.tiebreak'],
            ['quantity' => Sql::quantity($totals?->quantity), 'extra_cost' => Sql::money($totals?->extra_cost)],
        );
    }

    /**
     * The period's variance lines as one derived table `x`.
     */
    private function lines(ReportContext $context): Builder
    {
        $received = 'ROUND(l.unit_cost * (100 - l.discount_percent) / 100, 4)';
        $query = DB::table('goods_receipt_lines as l')
            ->join('goods_receipts as r', 'r.id', '=', 'l.goods_receipt_id')
            ->join('suppliers as su', 'su.id', '=', 'r.supplier_id')
            ->join('product_variants as pv', 'pv.id', '=', 'l.variant_id')
            ->join('products as p', 'p.id', '=', 'pv.product_id')
            ->leftJoin('users as u', 'u.id', '=', 'r.variance_approved_by')
            ->where('r.organization_id', $context->organizationId)->where('r.status', 'posted')
            ->where('r.invoice_date', '>=', $context->from())
            ->where('r.invoice_date', '<', $context->toExclusive())
            ->whereNotNull('l.purchase_order_line_id')
            ->whereNotNull('l.ordered_unit_cost')
            ->whereNotNull('l.price_variance_percent')
            ->where('l.price_variance_percent', '<>', 0);
        $context->scopeBranches($query, 'r.branch_id');

        if ($context->param('only_over_tolerance') === true) {
            $tolerance = DB::table('purchase_approval_settings')->where('organization_id', $context->organizationId)->value('price_tolerance_percent');
            $query->where('l.price_variance_percent', '>', Sql::plain($tolerance ?? self::DEFAULT_TOLERANCE));
        }

        $query->selectRaw('CAST(l.id AS TEXT) as id, '.$context->sql->date('r.invoice_date').' as date, r.number as number, r.id as goods_receipt_id, '
            .'su.name as supplier_name, p.name as product_name, pv.name as variant_name, l.ordered_unit_cost as ordered, '
            ."{$received} as received, l.price_variance_percent as variance_percent, l.accepted_quantity as quantity, "
            ."ROUND(({$received} - l.ordered_unit_cost) * l.accepted_quantity, 2) as extra_cost, u.name as approved_by, "
            ."r.number || ':' || CAST(l.id AS TEXT) as tiebreak");

        return DB::query()->fromSub($query, 'x');
    }
}
