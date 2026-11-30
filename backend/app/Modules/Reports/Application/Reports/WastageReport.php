<?php

namespace App\Modules\Reports\Application\Reports;

use App\Modules\Reports\Application\Contracts\Report;
use App\Modules\Reports\Application\ReportContext;
use App\Modules\Reports\Application\ReportResult;
use App\Modules\Reports\Application\Support\Names;
use App\Modules\Reports\Application\Support\Sql;
use App\Modules\Reports\Domain\ReportColumn;
use App\Modules\Reports\Domain\ReportDefinition;
use App\Modules\Reports\Domain\ReportGroup;
use App\Modules\Reports\Domain\ReportParam;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * SC6 wastage: stock lost in the period, per reason, product, category, store or month.
 *   adjustments   decrease lines of posted stock adjustments (damage, expiry, theft, stock
 *                 count, correction, other) and stocktake losses, dated when they were posted
 *                 (a write-off approved later: its approval); value = |quantity| × the line's
 *                 posted unit cost, rounded per line — exactly the "Stock lost" debits to
 *                 inventory adjustments in the books;
 *   transfers     units lost in transit on received transfers (damaged or short: sent −
 *                 received), dated when received, at the transfer's unit cost (its loss_total).
 *                 Transfers are not journaled, so this part is not in the books;
 *   rejected at receiving (SC5)  units rejected at the quality check, dated by the receipt
 *                 date, at the receipt line's effective unit cost: one information-only row
 *                 at the end, outside the totals and shares (they never entered stock).
 * Rows come largest value first; share = the row's value ÷ the total.
 */
class WastageReport implements Report
{
    private const GROUPS = ['reason' => 'Reason', 'product' => 'Product', 'category' => 'Category', 'store' => 'Store', 'month' => 'Month'];

    public const REASONS = [
        'damage' => 'Damage', 'expiry' => 'Expiry', 'theft' => 'Theft', 'count' => 'Stock count', 'stocktake' => 'Stocktake',
        'correction' => 'Correction', 'other' => 'Other', 'transfer_loss' => 'Lost in transfer',
    ];

    public const REJECTED = 'Rejected at receiving';

    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'wastage',
            title: 'Wastage',
            description: 'Stock written off, lost in stocktakes and lost in transfer, per reason, product, category, store or month; rejections at receiving shown apart.',
            group: ReportGroup::Inventory,
            permission: 'reports.view',
            params: [ReportParam::dateFrom(), ReportParam::dateTo(), ReportParam::branch(), ReportParam::groupBy(self::GROUPS, 'reason')],
            columns: [
                ReportColumn::text('group', 'Group')->notSortable(),
                ReportColumn::quantity('quantity', 'Quantity')->notSortable(),
                ReportColumn::money('value', 'Value at cost', costSensitive: true)->notSortable(),
                ReportColumn::percent('share', 'Share of total', costSensitive: true)->notSortable(),
            ],
            // Rows keep the report's order: largest loss first, "Rejected at receiving" last.
            defaultSort: null,
        );
    }

    public function run(ReportContext $context): ReportResult
    {
        $groupBy = (string) $context->param('group_by', 'reason');
        $sql = $context->sql;
        $posted = 'COALESCE(a.approved_at, a.created_at)';
        [$adjustmentKey, $transferKey] = match ($groupBy) {
            'product' => ['pv.product_id', 'pv.product_id'],
            'category' => ['p.category_id', 'p.category_id'],
            'store' => ['a.store_id', 't.to_store_id'],
            'month' => [$sql->localMonth($posted), $sql->localMonth('t.completed_at')],
            default => ["CASE WHEN EXISTS (SELECT 1 FROM stocktakes st WHERE st.adjustment_id = a.id) THEN 'stocktake' ELSE a.reason::text END", "'transfer_loss'"],
        };

        $adjustments = DB::table('stock_adjustment_lines as l')
            ->join('stock_adjustments as a', 'a.id', '=', 'l.stock_adjustment_id')
            ->join('product_variants as pv', 'pv.id', '=', 'l.variant_id')
            ->join('products as p', 'p.id', '=', 'pv.product_id')
            ->where('a.organization_id', $context->organizationId)
            ->where('a.status', 'posted')
            ->where('l.quantity', '<', 0)
            ->whereRaw("{$posted} >= ?", [$context->fromInstant()])
            ->whereRaw("{$posted} < ?", [$context->toInstant()])
            ->groupByRaw($adjustmentKey)
            ->selectRaw("{$adjustmentKey} AS group_id, SUM(-l.quantity) AS quantity, SUM(ROUND(-l.quantity * l.unit_cost, 2)) AS value");
        $context->scopeBranches($adjustments, 'a.branch_id');

        $lost = '(tl.quantity - COALESCE(tl.received_quantity, tl.quantity))';
        $transfers = DB::table('stock_transfer_lines as tl')
            ->join('stock_transfers as t', 't.id', '=', 'tl.stock_transfer_id')
            ->join('product_variants as pv', 'pv.id', '=', 'tl.variant_id')
            ->join('products as p', 'p.id', '=', 'pv.product_id')
            ->where('t.organization_id', $context->organizationId)
            ->where('t.status', 'received')
            ->whereRaw("{$lost} > 0")
            ->where('t.completed_at', '>=', $context->fromInstant())
            ->where('t.completed_at', '<', $context->toInstant())
            // By reason every transfer loss is one row: no GROUP BY on the constant (PostgreSQL refuses it).
            ->when($groupBy !== 'reason', fn (Builder $q) => $q->groupByRaw($transferKey))
            ->havingRaw('COUNT(*) > 0')
            ->selectRaw("{$transferKey} AS group_id, SUM({$lost}) AS quantity, SUM(ROUND({$lost} * tl.unit_cost, 2)) AS value");
        $context->scopeBranches($transfers, 't.to_branch_id');

        $groups = [];
        foreach ([...$adjustments->get(), ...$transfers->get()] as $g) {
            $key = (string) ($g->group_id ?? '');
            $groups[$key] ??= ['group_id' => $g->group_id, 'quantity' => '0.000', 'value' => '0.00'];
            $groups[$key]['quantity'] = Decimal::add($groups[$key]['quantity'], Sql::quantity($g->quantity), 3);
            $groups[$key]['value'] = Decimal::add($groups[$key]['value'], Sql::money($g->value), 2);
        }

        $total = ['quantity' => '0.000', 'value' => '0.00'];
        foreach ($groups as $g) {
            $total['quantity'] = Decimal::add($total['quantity'], $g['quantity'], 3);
            $total['value'] = Decimal::add($total['value'], $g['value'], 2);
        }
        $names = $this->names($context, $groupBy, array_keys($groups));
        $rows = array_map(fn (array $g) => [
            'group_id' => $g['group_id'],
            'group' => $names[(string) ($g['group_id'] ?? '')] ?? ($groupBy === 'category' ? 'No category' : 'Unknown'),
            'quantity' => $g['quantity'],
            'value' => $g['value'],
            'share' => Sql::percent($g['value'], $total['value']),
            'info_only' => false,
        ], array_values($groups));
        usort($rows, fn (array $a, array $b) => Decimal::compare($b['value'], $a['value']) ?: strcmp($a['group'], $b['group']));

        $rejected = $this->rejected($context);
        if ($rejected !== null) {
            $rows[] = ['group_id' => null, 'group' => self::REJECTED, 'share' => null, 'info_only' => true] + $rejected;
        }

        return ReportResult::rows($rows, $total + ['share' => Decimal::isZero($total['value']) ? null : '100.00'], ['group' => self::GROUPS[$groupBy] ?? 'Reason']);
    }

    /**
     * @param  list<string>  $keys
     * @return array<string, string>
     */
    private function names(ReportContext $context, string $groupBy, array $keys): array
    {
        return match ($groupBy) {
            'product' => Names::of('product', $context->organizationId, $keys),
            'category' => Names::of('category', $context->organizationId, $keys),
            'store' => Names::of('store', $context->organizationId, $keys),
            'month' => array_combine($keys, $keys),
            default => array_intersect_key(self::REASONS, array_flip($keys)),
        };
    }

    /**
     * @return array{quantity: string, value: string}|null
     */
    private function rejected(ReportContext $context): ?array
    {
        $query = DB::table('goods_receipt_lines as grl')
            ->join('goods_receipts as gr', 'gr.id', '=', 'grl.goods_receipt_id')
            ->where('gr.organization_id', $context->organizationId)
            ->where('grl.rejected_quantity', '>', 0)
            ->where('gr.invoice_date', '>=', $context->from())
            ->where('gr.invoice_date', '<=', $context->to());
        $context->scopeBranches($query, 'gr.branch_id');
        /** @var Builder $query */
        $row = $query->selectRaw('COUNT(*) AS n, SUM(grl.rejected_quantity) AS quantity, SUM(ROUND(grl.rejected_quantity * grl.effective_unit_cost, 2)) AS value')->first();

        return $row === null || (int) $row->n === 0 ? null : ['quantity' => Sql::quantity($row->quantity), 'value' => Sql::money($row->value)];
    }
}
