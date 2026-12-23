<?php

namespace App\Modules\Inventory\Infrastructure\Purge;

use App\Modules\Products\Application\Contracts\ProductPurgeStep;
use Illuminate\Support\Facades\DB;

/**
 * PD1: a product deleted for good takes its empty stock levels and its reorder rules along.
 * A stock level that still holds stock, and every movement, batch or count, stays: the
 * variant's delete is then refused by its foreign keys.
 */
class PurgeVariantStockSettings implements ProductPurgeStep
{
    public function purge(string $productId, array $variantIds): void
    {
        if ($variantIds === []) {
            return;
        }
        DB::table('stock_levels')->whereIn('variant_id', $variantIds)->where('quantity', 0)->delete();
        DB::table('stock_reorder_rules')->whereIn('variant_id', $variantIds)->delete();
    }
}
