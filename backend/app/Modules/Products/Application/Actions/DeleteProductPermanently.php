<?php

namespace App\Modules\Products\Application\Actions;

use App\Modules\Products\Application\Contracts\ProductPurgeStep;
use App\Modules\Products\Infrastructure\Models\Product;
use App\Modules\Products\Infrastructure\Models\ProductImage;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Contracts\Container\Container;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * PD1: deletes a product for good (hard delete), as opposed to archiving it (ArchiveProduct,
 * soft delete). Only a product that was never used can go: no sale, order, purchase, stock
 * movement, batch, stock count, review or other record of it. The database decides — every
 * table that records history refers to the product or its variants with a RESTRICT foreign
 * key — so a product with history is refused (409 PRODUCT_HAS_HISTORY) and nothing changes;
 * it can still be archived.
 *
 * Its own rows go with it: variants, barcodes, prices, pictures (and their files, after
 * commit), kit components, and through the ProductPurgeStep of each module its empty stock
 * levels, reorder rules, supplier catalog entries and web listing.
 */
class DeleteProductPermanently
{
    private const DISK = 'public';

    /** PostgreSQL restrict_violation (RESTRICT keys) and foreign_key_violation (NO ACTION keys). */
    private const REFUSED = ['23001', '23503'];

    public function __construct(private readonly AuditTrail $audit, private readonly Container $container) {}

    public function delete(Product $product): void
    {
        $paths = DB::transaction(function () use ($product) {
            // One delete at a time per product; a sale started meanwhile waits on the variant rows.
            $locked = Product::withTrashed()->whereKey($product->getKey())->lockForUpdate()->firstOrFail();
            /** @var list<string> $variantIds */
            $variantIds = DB::table('product_variants')->where('product_id', $locked->id)->orderBy('id')->lockForUpdate()->pluck('id')->all();
            $paths = ProductImage::query()->where('product_id', $locked->id)->pluck('path')->all();
            $snapshot = ['name' => $locked->name, 'variants' => count($variantIds)];

            try {
                foreach ($this->container->tagged(ProductPurgeStep::TAG) as $step) {
                    /** @var ProductPurgeStep $step */
                    $step->purge($locked->id, $variantIds);
                }
                if ($variantIds !== []) {
                    // A kit's own recipe (a product used as a component elsewhere is history-like: refused).
                    DB::table('product_components')->whereIn('kit_variant_id', $variantIds)->delete();
                    DB::table('product_variants')->whereIn('id', $variantIds)->delete();
                }
                $locked->forceDelete();
            } catch (QueryException $e) {
                if (in_array((string) $e->getCode(), self::REFUSED, true)) {
                    throw new BusinessRuleViolation(
                        'PRODUCT_HAS_HISTORY',
                        'This product has sales, orders, purchases, stock or other records, so it cannot be deleted for good. Archive it instead.',
                        status: 409,
                    );
                }
                throw $e;
            }

            $this->audit->record('product.deleted', $locked, old: $snapshot);

            return $paths;
        });

        // Files go only once the rows are gone for sure.
        if ($paths !== []) {
            Storage::disk(self::DISK)->delete($paths);
        }
    }
}
