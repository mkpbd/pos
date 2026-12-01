<?php

use App\Modules\Shared\Infrastructure\Persistence\ConcurrentIndex;
use Illuminate\Database\Migrations\Migration;

/**
 * H2b (docs/PERFORMANCE.md): the dead stock report looks up the last receipt (opening stock,
 * purchase receipt, transfer in, adjustment in, kit assembly in) of every variant it lists. Over
 * the whole ledger that read every movement of the organization (3 M rows, ~130 ms); this partial
 * index holds only the inbound receipt movements (a fifth of the ledger) and answers the
 * per-variant maximum index-only. Its predicate must match DeadStockReport::RECEIVED.
 * Built CONCURRENTLY.
 */
return new class extends Migration
{
    public $withinTransaction = false;

    public function up(): void
    {
        ConcurrentIndex::create('stock_movements_receipts_index',
            "stock_movements (organization_id, variant_id, created_at) INCLUDE (branch_id, store_id) WHERE quantity > 0 AND type IN ('opening', 'purchase_receipt', 'transfer_in', 'adjustment_in', 'assembly_in')");
    }

    public function down(): void
    {
        ConcurrentIndex::drop('stock_movements_receipts_index');
    }
};
