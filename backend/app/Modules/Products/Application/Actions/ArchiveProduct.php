<?php

namespace App\Modules\Products\Application\Actions;

use App\Modules\Products\Infrastructure\Models\Product;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Archiving (soft delete) hides a product from the catalogue and the POS while keeping
 * it for historical documents. Its SKUs and barcodes stay reserved so that restoring
 * it is always possible.
 */
class ArchiveProduct
{
    public function __construct(private readonly AuditTrail $audit) {}

    public function archive(Product $product): void
    {
        DB::transaction(function () use ($product) {
            $product->delete();
            $this->audit->record('product.archived', $product, old: ['name' => $product->name]);
        });
    }

    /**
     * Archives several products at once (the products list's "Archive selected"): all or none.
     * Every id must be a product of the organization that is not archived yet; each is audited
     * as when archived one by one.
     *
     * @param  list<string>  $productIds
     */
    public function archiveMany(array $productIds): int
    {
        return DB::transaction(function () use ($productIds) {
            $products = Product::query()->whereKey($productIds)->orderBy('id')->lockForUpdate()->get();
            if ($products->count() !== count($productIds)) {
                throw ValidationException::withMessages(['product_ids' => ['Some of the chosen products no longer exist or are archived already. Reload the list and try again.']]);
            }
            foreach ($products as $product) {
                $this->archive($product);
            }

            return $products->count();
        });
    }

    public function restore(Product $product): Product
    {
        return DB::transaction(function () use ($product) {
            $product->restore();
            $this->audit->record('product.restored', $product, new: ['name' => $product->name]);

            return $product;
        });
    }
}
