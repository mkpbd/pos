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

    /** The kind of record that keeps a product, by the table whose foreign key refused the delete. */
    private const REASONS = [
        'sales' => ['sale_lines', 'sale_line_serials', 'sale_return_lines', 'layaway_lines'],
        'orders' => ['order_lines'],
        'purchases' => ['purchase_order_lines', 'goods_receipt_lines', 'purchase_return_lines', 'purchase_requisition_lines', 'rfq_lines', 'landed_cost_allocations', 'supplier_price_history'],
        'stock' => ['stock_levels', 'stock_movements', 'stock_adjustment_lines', 'stock_transfer_lines', 'stocktake_lines', 'batches', 'serial_numbers', 'stock_assemblies', 'stock_assembly_lines'],
        'kits' => ['product_components'],
        'reviews' => ['reviews'],
    ];

    public function __construct(private readonly AuditTrail $audit, private readonly Container $container) {}

    public function delete(Product $product): void
    {
        $paths = DB::transaction(function () use ($product) {
            // One delete at a time per product; a sale started meanwhile waits on the variant rows.
            [$locked, $variantIds] = $this->lock($product);
            $paths = ProductImage::query()->where('product_id', $locked->id)->pluck('path')->all();
            $snapshot = ['name' => $locked->name, 'variants' => count($variantIds)];

            try {
                $this->removeRows($locked, $variantIds);
                $locked->forceDelete();
            } catch (QueryException $e) {
                $reason = $this->reason($e);
                throw new BusinessRuleViolation(
                    'PRODUCT_HAS_HISTORY',
                    'This product has sales, orders, purchases, stock or other records, so it cannot be deleted for good. Archive it instead.',
                    details: ['reason' => $reason],
                    status: 409,
                );
            }

            $this->audit->record('product.deleted', $locked, old: $snapshot);

            return $paths;
        });

        // Files go only once the rows are gone for sure.
        if ($paths !== []) {
            Storage::disk(self::DISK)->delete($paths);
        }
    }

    /**
     * Whether delete() would go through, asked before the person confirms: null when it would,
     * otherwise what keeps the product (sales, orders, purchases, stock, kits, reviews or other).
     * The same deletes run and are rolled back, so the database decides here too; no file is touched.
     */
    public function blocker(Product $product): ?string
    {
        DB::beginTransaction();
        try {
            [$locked, $variantIds] = $this->lock($product);
            $this->removeRows($locked, $variantIds);
            DB::table('products')->where('id', $locked->id)->delete();

            return null;
        } catch (QueryException $e) {
            return $this->reason($e);
        } finally {
            DB::rollBack();
        }
    }

    /** @return array{Product, list<string>} */
    private function lock(Product $product): array
    {
        $locked = Product::withTrashed()->whereKey($product->getKey())->lockForUpdate()->firstOrFail();
        /** @var list<string> $variantIds */
        $variantIds = DB::table('product_variants')->where('product_id', $locked->id)->orderBy('id')->lockForUpdate()->pluck('id')->all();

        return [$locked, $variantIds];
    }

    /** @param  list<string>  $variantIds */
    private function removeRows(Product $locked, array $variantIds): void
    {
        foreach ($this->container->tagged(ProductPurgeStep::TAG) as $step) {
            /** @var ProductPurgeStep $step */
            $step->purge($locked->id, $variantIds);
        }
        if ($variantIds !== []) {
            // A kit's own recipe (a product used as a component elsewhere is history-like: refused).
            DB::table('product_components')->whereIn('kit_variant_id', $variantIds)->delete();
            DB::table('product_variants')->whereIn('id', $variantIds)->delete();
        }
    }

    /** The reason a refused delete gives; any other database error is rethrown. */
    private function reason(QueryException $e): string
    {
        if (! in_array((string) $e->getCode(), self::REFUSED, true)) {
            throw $e;
        }
        // "... violates [RESTRICT setting of] foreign key constraint "x" on table "sale_lines"": the table that holds the record.
        if (preg_match('/foreign key constraint "[^"]+" on table "([^"]+)"/', $e->getMessage(), $m) === 1) {
            foreach (self::REASONS as $reason => $tables) {
                if (in_array($m[1], $tables, true)) {
                    return $reason;
                }
            }
        }

        return 'other';
    }
}
