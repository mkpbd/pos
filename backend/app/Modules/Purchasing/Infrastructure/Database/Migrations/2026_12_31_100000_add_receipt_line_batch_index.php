<?php

use App\Modules\Shared\Infrastructure\Persistence\ConcurrentIndex;
use Illuminate\Database\Migrations\Migration;

/**
 * H2a (docs/PERFORMANCE.md): the near-expiry worklist looks up the last supplier of every
 * batch with stock (`goods_receipt_lines.batch_id = stock_levels.batch_id`, a lateral subquery
 * per row); without an index each lookup scanned every receipt line (2.1 s for 1 300 batches
 * over 43 000 lines). Partial: most lines have no batch. Built CONCURRENTLY.
 */
return new class extends Migration
{
    public $withinTransaction = false;

    public function up(): void
    {
        ConcurrentIndex::create('goods_receipt_lines_batch_id_index', 'goods_receipt_lines (batch_id) WHERE batch_id IS NOT NULL',
            'goods_receipt_lines (batch_id)');
    }

    public function down(): void
    {
        ConcurrentIndex::drop('goods_receipt_lines_batch_id_index');
    }
};
