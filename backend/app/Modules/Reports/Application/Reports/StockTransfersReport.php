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
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * R2: stock transfers between stores, one row per transfer created in the period (paged in
 * SQL): where from and to, status, lines, the quantity sent and what arrived (received,
 * damaged, short), the value sent at the source's cost and the loss booked at receiving.
 * A transfer is in scope when either its source or its destination branch is; the store filter
 * matches either end. Value and loss are cost-sensitive. Rows link to the transfer
 * (`document_type` `stock_transfer`).
 */
class StockTransfersReport implements Report
{
    private const STATUSES = ['requested' => 'Requested', 'in_transit' => 'In transit', 'received' => 'Received', 'cancelled' => 'Cancelled', 'rejected' => 'Rejected'];

    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'stock_transfers',
            title: 'Stock transfers',
            description: 'Transfers between stores in the period: from, to, status, quantity sent and received, damage and shortage, value at cost and loss.',
            group: ReportGroup::Inventory,
            permission: 'reports.view',
            params: [
                ReportParam::dateFrom(), ReportParam::dateTo(), ReportParam::branch(), ReportParam::store(),
                ReportParam::enum('status', 'Status', self::STATUSES),
            ],
            columns: [
                ReportColumn::dateTime('date', 'Date'),
                ReportColumn::text('document', 'Transfer'),
                ReportColumn::text('from_store', 'From'),
                ReportColumn::text('to_store', 'To'),
                ReportColumn::text('status', 'Status'),
                ReportColumn::number('lines', 'Lines')->notSortable(),
                ReportColumn::quantity('quantity', 'Sent'),
                ReportColumn::quantity('received_quantity', 'Received'),
                ReportColumn::quantity('damaged_quantity', 'Damaged')->notSortable(),
                ReportColumn::quantity('short_quantity', 'Short')->notSortable(),
                ReportColumn::money('value', 'Value at cost', costSensitive: true),
                ReportColumn::money('loss_total', 'Loss', costSensitive: true),
            ],
            defaultSort: '-date',
        );
    }

    public function run(ReportContext $context): ReportResult
    {
        $query = $this->base($context)
            ->join('stores as fs', 'fs.id', '=', 't.from_store_id')
            ->join('stores as ts', 'ts.id', '=', 't.to_store_id')
            ->join('branches as fb', 'fb.id', '=', 't.from_branch_id')
            ->join('branches as tb', 'tb.id', '=', 't.to_branch_id')
            ->select([
                't.id', 't.number', 't.status', 't.created_at', 't.loss_total', 't.from_store_id', 't.to_store_id', 't.from_branch_id', 't.to_branch_id',
                'fs.name as from_store_name', 'ts.name as to_store_name', 'fb.name as from_branch_name', 'tb.name as to_branch_name',
                'l.lines', 'l.quantity', 'l.received_quantity', 'l.damaged_quantity', 'l.value',
            ]);

        $sum = $this->base($context)
            ->selectRaw('COUNT(*) as transfers, SUM(l.quantity) as quantity, SUM(l.received_quantity) as received_quantity, SUM(l.damaged_quantity) as damaged_quantity, '
                .'SUM(CASE WHEN l.received_quantity IS NULL THEN 0 ELSE l.quantity - l.received_quantity - l.damaged_quantity END) as short_quantity, '
                .'SUM(l.value) as value, SUM(t.loss_total) as loss_total')
            ->first();
        $totals = [
            'transfers' => (int) ($sum?->transfers ?? 0),
            'quantity' => Sql::quantity($sum?->quantity),
            'received_quantity' => Sql::quantity($sum?->received_quantity),
            'damaged_quantity' => Sql::quantity($sum?->damaged_quantity),
            'short_quantity' => Sql::quantity($sum?->short_quantity),
            'value' => Sql::money($sum?->value),
            'loss_total' => Sql::money($sum?->loss_total),
        ];

        $timezone = $context->timezone;

        return ReportResult::query(
            $query,
            fn (Collection $rows) => $rows->map(function ($t) use ($timezone) {
                $received = $t->received_quantity === null ? null : Sql::quantity($t->received_quantity);
                $damaged = Sql::quantity($t->damaged_quantity);
                $quantity = Sql::quantity($t->quantity);

                return [
                    'id' => $t->id,
                    'document_type' => 'stock_transfer',
                    'document_id' => $t->id,
                    'document' => $t->number,
                    'date' => CarbonImmutable::parse($t->created_at, 'UTC')->setTimezone($timezone)->toIso8601String(),
                    'from_store_id' => $t->from_store_id,
                    'from_branch_id' => $t->from_branch_id,
                    'from_store' => $t->from_branch_name === $t->from_store_name ? $t->from_store_name : $t->from_branch_name.' — '.$t->from_store_name,
                    'to_store_id' => $t->to_store_id,
                    'to_branch_id' => $t->to_branch_id,
                    'to_store' => $t->to_branch_name === $t->to_store_name ? $t->to_store_name : $t->to_branch_name.' — '.$t->to_store_name,
                    'status_code' => $t->status,
                    'status' => self::STATUSES[$t->status] ?? ucfirst(str_replace('_', ' ', (string) $t->status)),
                    'lines' => (int) $t->lines,
                    'quantity' => $quantity,
                    'received_quantity' => $received,
                    'damaged_quantity' => $damaged,
                    'short_quantity' => $received === null ? null : Decimal::sub(Decimal::sub($quantity, $received, 3), $damaged, 3),
                    'value' => Sql::money($t->value),
                    'loss_total' => Sql::money($t->loss_total),
                ];
            })->values()->all(),
            [
                'date' => 't.created_at', 'document' => 't.number', 'from_store' => 'fs.name', 'to_store' => 'ts.name', 'status' => 't.status',
                'quantity' => 'l.quantity', 'received_quantity' => 'l.received_quantity', 'value' => 'l.value', 'loss_total' => 't.loss_total',
                ReportRunner::TIEBREAK => 't.id',
            ],
            $totals,
        );
    }

    private function base(ReportContext $context): Builder
    {
        $lines = DB::table('stock_transfer_lines')
            ->groupBy('stock_transfer_id')
            ->selectRaw('stock_transfer_id, COUNT(*) as lines, SUM(quantity) as quantity, SUM(received_quantity) as received_quantity, SUM(damaged_quantity) as damaged_quantity, SUM(quantity * unit_cost) as value');

        $query = DB::table('stock_transfers as t')
            ->leftJoinSub($lines, 'l', 'l.stock_transfer_id', '=', 't.id')
            ->where('t.organization_id', $context->organizationId)
            ->where('t.created_at', '>=', $context->fromInstant())
            ->where('t.created_at', '<', $context->toInstant());
        if ($context->branchIds !== null) {
            $ids = $context->branchIds;
            $query->where(fn (Builder $q) => $q->whereIn('t.from_branch_id', $ids)->orWhereIn('t.to_branch_id', $ids));
        }

        return $query
            ->when($context->param('store_id'), fn (Builder $q, string $id) => $q->where(fn (Builder $w) => $w->where('t.from_store_id', $id)->orWhere('t.to_store_id', $id)))
            ->when($context->param('status'), fn (Builder $q, string $status) => $q->where('t.status', $status));
    }
}
