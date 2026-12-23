<?php

namespace App\Modules\Purchasing\Infrastructure\Purge;

use App\Modules\Products\Application\Contracts\ProductPurgeStep;
use Illuminate\Support\Facades\DB;

/**
 * PD1: a product deleted for good leaves the suppliers' catalogs. Its price history, purchase
 * orders, receipts and returns stay, and their foreign keys refuse the delete.
 */
class PurgeSupplierCatalog implements ProductPurgeStep
{
    public function purge(string $productId, array $variantIds): void
    {
        if ($variantIds !== []) {
            DB::table('supplier_products')->whereIn('variant_id', $variantIds)->delete();
        }
    }
}
