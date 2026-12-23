<?php

namespace App\Modules\OnlineCatalog\Infrastructure\Purge;

use App\Modules\Products\Application\Contracts\ProductPurgeStep;
use Illuminate\Support\Facades\DB;

/**
 * PD1: a product deleted for good leaves the online store: its web listing goes (the
 * variants' listings follow the variants). Orders and reviews of it stay, and their foreign
 * keys refuse the delete.
 */
class PurgeProductListing implements ProductPurgeStep
{
    public function purge(string $productId, array $variantIds): void
    {
        DB::table('product_listings')->where('product_id', $productId)->delete();
    }
}
