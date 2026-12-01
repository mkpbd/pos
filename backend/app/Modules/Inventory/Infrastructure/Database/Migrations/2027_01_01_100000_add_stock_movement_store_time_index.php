<?php

use App\Modules\Shared\Infrastructure\Persistence\ConcurrentIndex;
use Illuminate\Database\Migrations\Migration;

/**
 * H2b (docs/PERFORMANCE.md): reorder suggestions read a store's sales movements of a time range
 * (the last 30 days, last year's window, the reorder candidates). The (organization_id,
 * created_at) index fetched every movement of the organization in the range from the heap and
 * dropped the other stores (~410 ms for last year's window); this one reads only the store's
 * (a bitmap scan, so no covering columns). Built CONCURRENTLY.
 */
return new class extends Migration
{
    public $withinTransaction = false;

    public function up(): void
    {
        ConcurrentIndex::create('stock_movements_store_id_created_at_index', 'stock_movements (store_id, created_at)', 'stock_movements (store_id, created_at)');
    }

    public function down(): void
    {
        ConcurrentIndex::drop('stock_movements_store_id_created_at_index');
    }
};
