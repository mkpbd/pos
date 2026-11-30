<?php

namespace App\Modules\Inventory\Infrastructure\Queries;

use App\Modules\Inventory\Infrastructure\Models\Batch;
use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * SC6 §1: where one batch came from and went — read from the stock ledger (every movement
 * carries its batch and document) joined to the documents' tables of Purchasing, Sales and
 * Orders, the way Reports reads them. Sales and web orders are netted per document
 * (cancellations and order edits reference the same sale / order).
 *
 * Every list holds at most LIMIT rows (newest first) plus its full count. `$branchIds` (null =
 * every branch) limits everything to the branches a user may see.
 */
class BatchTrace
{
    public const LIMIT = 500;

    private const MOVE_TYPES = ['transfer_out', 'transfer_in', 'opening', 'adjustment_in', 'adjustment_out', 'purchase_return', 'assembly_in', 'assembly_out'];

    /**
     * @param  ?list<string>  $branchIds
     * @return array{totals: array<string, string>, on_hand: list<array{store_id: string, quantity: string}>, receipts: array{count: int, rows: list<array<string, mixed>>}, moves: array{count: int, rows: list<array<string, mixed>>}, sales: array{count: int, rows: list<array<string, mixed>>}, web_orders: array{count: int, rows: list<array<string, mixed>>}, returns: array{count: int, rows: list<array<string, mixed>>}}
     */
    public function trace(Batch $batch, ?array $branchIds): array
    {
        $base = fn (): Builder => DB::table('stock_movements as m')
            ->where('m.organization_id', $batch->organization_id)
            ->where('m.batch_id', $batch->id)
            ->when($branchIds !== null, fn (Builder $q) => $q->whereIn('m.branch_id', $branchIds));

        $byType = $base()->groupBy('m.type')->selectRaw('m.type, sum(m.quantity) as quantity')->pluck('quantity', 'type')->map(fn ($q) => (string) $q);
        $sum = fn (array $types) => array_reduce($types, fn (string $s, string $t) => Decimal::add($s, $byType[$t] ?? '0', 3), '0.000');
        $onHand = $this->onHand([$batch->id], $branchIds)[$batch->id] ?? [];

        return [
            'totals' => [
                'received' => $sum(['purchase_receipt', 'opening']),
                'sold' => Decimal::negate($sum(['sale', 'sale_cancellation', 'online_order', 'online_order_cancel']), 3),
                'returned_by_customers' => $sum(['sale_return', 'online_return']),
                'returned_to_supplier' => Decimal::negate($sum(['purchase_return']), 3),
                'written_off' => Decimal::negate($sum(['adjustment_out']), 3),
                'on_hand' => array_reduce($onHand, fn (string $s, array $r) => Decimal::add($s, $r['quantity'], 3), '0.000'),
            ],
            'on_hand' => $onHand,
            'receipts' => $this->capped($base()
                ->where('m.type', 'purchase_receipt')->where('m.reference_type', 'goods_receipt')
                ->join('goods_receipts as g', 'g.id', '=', 'm.reference_id')
                ->leftJoin('suppliers as s', 's.id', '=', 'g.supplier_id')
                ->groupBy('g.id', 'g.number', 'g.supplier_id', 's.name', 'm.store_id')
                ->selectRaw('g.id, g.number, g.supplier_id, s.name as supplier_name, m.store_id, sum(m.quantity) as quantity, min(m.created_at) as date'),
                fn (object $r) => [
                    'id' => $r->id,
                    'number' => $r->number,
                    'date' => $this->date($r->date),
                    'supplier' => ['id' => $r->supplier_id, 'name' => $r->supplier_name],
                    'store_id' => $r->store_id,
                    'quantity' => Decimal::round((string) $r->quantity, 3),
                ]),
            'moves' => $this->capped($base()
                ->whereIn('m.type', self::MOVE_TYPES)
                ->leftJoin('stock_adjustments as a', fn ($j) => $j->on('a.id', '=', 'm.reference_id')->where('m.reference_type', '=', 'stock_adjustment'))
                ->leftJoin('purchase_returns as pr', fn ($j) => $j->on('pr.id', '=', 'm.reference_id')->where('m.reference_type', '=', 'purchase_return'))
                ->leftJoin('suppliers as s', 's.id', '=', 'pr.supplier_id')
                ->groupBy('m.type', 'm.reference_type', 'm.reference_id', 'm.reference_number', 'm.store_id', 'a.reason', 'pr.supplier_id', 's.name')
                ->selectRaw('m.type, m.reference_type, m.reference_id, m.reference_number, m.store_id, a.reason, pr.supplier_id, s.name as supplier_name, sum(m.quantity) as quantity, min(m.created_at) as date'),
                fn (object $r) => [
                    'type' => $r->type,
                    'reference_type' => $r->reference_type,
                    'reference_id' => $r->reference_id,
                    'number' => $r->reference_number,
                    'date' => $this->date($r->date),
                    'store_id' => $r->store_id,
                    // Signed: positive = into the store.
                    'quantity' => Decimal::round((string) $r->quantity, 3),
                    'reason' => $r->reason,
                    'supplier' => $r->supplier_id === null ? null : ['id' => $r->supplier_id, 'name' => $r->supplier_name],
                ]),
            'sales' => $this->capped($this->sales($base()), fn (object $r) => $this->buyer($r)),
            'web_orders' => $this->capped($this->webOrders($base()), fn (object $r) => $this->buyer($r)),
            'returns' => $this->capped($base()
                ->whereIn('m.type', ['sale_return', 'online_return'])
                ->groupBy('m.type', 'm.reference_id', 'm.reference_number', 'm.store_id')
                ->selectRaw('m.type, m.reference_id, m.reference_number, m.store_id, sum(m.quantity) as quantity, min(m.created_at) as date'),
                fn (object $r) => [
                    'kind' => $r->type === 'sale_return' ? 'sale_return' : 'web_return',
                    'id' => $r->reference_id,
                    'number' => $r->reference_number,
                    'date' => $this->date($r->date),
                    'store_id' => $r->store_id,
                    'quantity' => Decimal::round((string) $r->quantity, 3),
                ]),
        ];
    }

    /**
     * The distinct customer phones (Bangladeshi mobiles, normalized) that bought from the batch
     * at the till or online and kept something — whatever the branch; the first customer seen wins.
     *
     * @return array<string, ?string> phone => customer id
     */
    public function recipients(Batch $batch): array
    {
        $base = fn (): Builder => DB::table('stock_movements as m')
            ->where('m.organization_id', $batch->organization_id)
            ->where('m.batch_id', $batch->id);

        $phones = [];
        foreach ([$this->sales($base()), $this->webOrders($base())] as $query) {
            foreach ($query->reorder()->orderBy('date')->orderBy('id')->cursor() as $row) {
                $phone = BangladeshMobile::normalize($row->customer_phone);
                if ($phone !== null && ! array_key_exists($phone, $phones)) {
                    $phones[$phone] = $row->customer_id;
                }
            }
        }

        return $phones;
    }

    /**
     * Quantity per store of each batch (non-zero levels only).
     *
     * @param  list<string>  $batchIds
     * @param  ?list<string>  $branchIds
     * @return array<string, list<array{store_id: string, quantity: string}>>
     */
    public function onHand(array $batchIds, ?array $branchIds): array
    {
        if ($batchIds === []) {
            return [];
        }

        return DB::table('stock_levels')
            ->whereIn('batch_id', $batchIds)
            ->where('quantity', '!=', 0)
            ->when($branchIds !== null, fn (Builder $q) => $q->whereIn('branch_id', $branchIds))
            ->orderBy('store_id')
            ->get(['batch_id', 'store_id', 'quantity'])
            ->groupBy('batch_id')
            ->map(fn ($rows) => $rows->map(fn (object $r) => ['store_id' => $r->store_id, 'quantity' => Decimal::round((string) $r->quantity, 3)])->values()->all())
            ->all();
    }

    /** Till sales still holding some of the batch (cancellations reference the same sale). */
    private function sales(Builder $base): Builder
    {
        return $base->whereIn('m.type', ['sale', 'sale_cancellation'])
            ->join('sales as s', 's.id', '=', 'm.reference_id')
            ->leftJoin('customers as c', 'c.id', '=', 's.customer_id')
            ->groupBy('s.id', 's.number', 's.sold_at', 's.store_id', 's.customer_id', 'c.name', 'c.phone')
            ->havingRaw('sum(m.quantity) < 0')
            ->selectRaw('s.id, s.number, s.sold_at as date, s.store_id, s.customer_id, c.name as customer_name, c.phone as customer_phone, -sum(m.quantity) as quantity');
    }

    /** Web orders still holding some of the batch (cancellations and edits reference the same order). */
    private function webOrders(Builder $base): Builder
    {
        return $base->whereIn('m.type', ['online_order', 'online_order_cancel'])
            ->join('orders as o', 'o.id', '=', 'm.reference_id')
            ->groupBy('o.id', 'o.number', 'o.placed_at', 'o.store_id', 'o.customer_id', 'o.contact_name', 'o.contact_phone')
            ->havingRaw('sum(m.quantity) < 0')
            ->selectRaw('o.id, o.number, o.placed_at as date, o.store_id, o.customer_id, o.contact_name as customer_name, o.contact_phone as customer_phone, -sum(m.quantity) as quantity');
    }

    /**
     * Raw customer details: the caller decides whether they are shown (and masks the phone).
     *
     * @return array<string, mixed>
     */
    private function buyer(object $r): array
    {
        return [
            'id' => $r->id,
            'number' => $r->number,
            'date' => $this->date($r->date),
            'store_id' => $r->store_id,
            'quantity' => Decimal::round((string) $r->quantity, 3),
            'customer_id' => $r->customer_id,
            'customer_name' => $r->customer_name,
            'customer_phone' => $r->customer_phone,
        ];
    }

    /**
     * @param  callable(object): array<string, mixed>  $map
     * @return array{count: int, rows: list<array<string, mixed>>}
     */
    private function capped(Builder $query, callable $map): array
    {
        return [
            'count' => DB::query()->fromSub($query, 'x')->count(),
            'rows' => $query->orderByDesc('date')->limit(self::LIMIT)->get()->map($map)->values()->all(),
        ];
    }

    private function date(?string $value): ?string
    {
        return $value === null ? null : Carbon::parse($value)->toIso8601String();
    }
}
