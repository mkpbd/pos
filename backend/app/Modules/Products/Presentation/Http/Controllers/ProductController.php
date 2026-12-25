<?php

namespace App\Modules\Products\Presentation\Http\Controllers;

use App\Modules\Catalog\Application\Contracts\CatalogDirectory;
use App\Modules\Products\Application\Actions\ArchiveProduct;
use App\Modules\Products\Application\Actions\BulkUpdateProducts;
use App\Modules\Products\Application\Actions\CreateProduct;
use App\Modules\Products\Application\Actions\DeleteProductPermanently;
use App\Modules\Products\Application\Actions\FindSellableVariant;
use App\Modules\Products\Application\Actions\GenerateBarcodes;
use App\Modules\Products\Application\Actions\ManageProductImages;
use App\Modules\Products\Application\Actions\SaveOptionImages;
use App\Modules\Products\Application\Actions\SaveProduct;
use App\Modules\Products\Application\Actions\SaveVariantGrid;
use App\Modules\Products\Application\Contracts\VariantStock;
use App\Modules\Products\Application\Contracts\VariantWebData;
use App\Modules\Products\Application\DTOs\ProductData;
use App\Modules\Products\Application\Queries\CatalogUsage;
use App\Modules\Products\Application\Queries\LabelData;
use App\Modules\Products\Domain\ProductType;
use App\Modules\Products\Infrastructure\Models\Product;
use App\Modules\Products\Infrastructure\Models\ProductImage;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Products\Presentation\Http\Exports\ProductsExport;
use App\Modules\Products\Presentation\Http\Requests\BulkUpdateProductsRequest;
use App\Modules\Products\Presentation\Http\Requests\SaveOptionImagesRequest;
use App\Modules\Products\Presentation\Http\Requests\SaveProductRequest;
use App\Modules\Products\Presentation\Http\Requests\SaveVariantGridRequest;
use App\Modules\Products\Presentation\Http\Resources\ProductResource;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class ProductController
{
    public function __construct(
        private readonly CatalogDirectory $catalog,
        private readonly TenantContext $tenant,
        private readonly VariantWebData $webData,
        private readonly VariantStock $stock,
    ) {}

    /**
     * List products
     *
     * `search` matches name, SKU and barcode. Filters: `category_id` (main or extra), `brand_id`, `type`,
     * `is_active`, `archived=1` (archived products only). UX2: `stock=low` (a variant at or below its
     * reorder level) or `stock=out` (no variant in stock) over the stores the user may see, and
     * `with_stock=1` adds each variant's `stock`; both need `inventory.view`. `sort`: `name`
     * (default), `created_at`, `updated_at`, `-` first for descending.
     */
    public function index(Request $request, ListExporter $exports): Response
    {
        $request->validate([
            'category_id' => ['sometimes', 'uuid'],
            'brand_id' => ['sometimes', 'uuid'],
            'type' => ['sometimes', Rule::enum(ProductType::class)],
            'is_active' => ['sometimes', 'boolean'],
            'archived' => ['sometimes', 'boolean'],
            'stock' => ['sometimes', Rule::in(['low', 'out'])],
            'with_stock' => ['sometimes', 'boolean'],
        ]);
        /** @var TenantUser $user */
        $user = $request->user();

        $search = trim((string) $request->query('search', ''));
        $query = Product::query()
            ->with(['variants' => fn ($q) => $q->withCount(['components', 'kitUsages']), 'variants.barcodes', 'images', 'extraCategories'])
            ->when($request->boolean('archived'), fn (Builder $q) => $q->onlyTrashed())
            ->when($request->query('category_id'), fn (Builder $q, string $id) => $q->inCategories([$id]))
            ->when($request->query('brand_id'), fn (Builder $q, string $id) => $q->where('brand_id', $id))
            ->when($request->query('type'), fn (Builder $q, string $type) => $q->where('type', $type))
            ->when($request->has('is_active'), fn (Builder $q) => $q->where('is_active', $request->boolean('is_active')))
            ->when($request->query('stock'), fn (Builder $q, string $state) => $this->whereStock($q, $user, $state))
            ->when($search !== '', function (Builder $q) use ($search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $q->where(fn (Builder $w) => $w
                    ->whereLike('name', $like)
                    ->orWhereHas('variants', fn (Builder $v) => $v
                        ->whereLike('sku', $like)
                        ->orWhereHas('barcodes', fn (Builder $b) => $b->where('barcode', $search))));
            });

        ListQuery::apply($query, $request, sortable: ['name', 'created_at', 'updated_at'], defaultSort: 'name')->orderBy('id');
        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, ProductsExport::class, RowSource::fromQuery($query, fn (Collection $products) => $products->map($this->presenter($request, $products))));
        }
        $page = $query->paginate(ListQuery::perPage($request));
        $products = collect($page->items());
        $extras = $request->boolean('with_stock')
            ? ['stock' => $this->stock->levels($user, $products->flatMap(fn (Product $p) => $p->track_stock ? $p->variants->pluck('id') : [])->all())]
            : [];
        $present = $this->presenter($request, $products, $extras);

        return ApiResponse::paginated($page, $present);
    }

    /**
     * Create a product
     *
     * RP1: `variants.*.compare_at_price` (the online store's regular price, above the selling
     * price) is saved with it for users with `online_catalog.manage`, and ignored otherwise.
     */
    public function store(SaveProductRequest $request, CreateProduct $create): JsonResponse
    {
        $data = $request->validated();
        $product = $create(ProductData::fromArray($data), $data['variants'] ?? [], (bool) $request->user()?->can('online_catalog.manage'));

        return ApiResponse::created($this->present($request, $product));
    }

    public function show(Request $request, Product $product): JsonResponse
    {
        return ApiResponse::success($this->present($request, $product));
    }

    public function update(SaveProductRequest $request, Product $product, SaveProduct $save): JsonResponse
    {
        $product = $save($product, ProductData::fromArray($request->validated()));

        return ApiResponse::success($this->present($request, $product));
    }

    /**
     * Edit many products at once
     *
     * SC10: `{product_ids: [...≤500], changes: {category_id?, add_category_ids?, brand_id?, tax_rate_id?, is_active?,
     * max_discount_percent?, reorder_level?, price?: {field, mode: set|percent|amount, value, round?}}}`
     * → `{products, variants}` changed. Prices that would drop to zero or below refuse the whole run (422).
     * MC2: `add_category_ids` (≤ 20) also shows the products in these categories and keeps the ones they have.
     */
    public function bulkUpdate(BulkUpdateProductsRequest $request, BulkUpdateProducts $bulk): JsonResponse
    {
        $data = $request->validated();

        return ApiResponse::success($bulk(array_values($data['product_ids']), $data['changes']));
    }

    /**
     * Archive several products
     *
     * `product_ids` (1–500): products of the organization, none archived yet; archived together
     * or not at all (422 when one is missing or archived already) → `{archived: n}`. Each is audited
     * as `product.archived`; restore them one by one from the archived list.
     */
    public function bulkArchive(Request $request, ArchiveProduct $archive): JsonResponse
    {
        $data = $request->validate([
            'product_ids' => ['required', 'array', 'min:1', 'max:'.BulkUpdateProducts::MAX_PRODUCTS],
            'product_ids.*' => ['uuid', 'distinct'],
        ]);

        return ApiResponse::success(['archived' => $archive->archiveMany(array_values($data['product_ids']))]);
    }

    /**
     * Archive a product
     */
    public function destroy(Product $product, ArchiveProduct $archive): JsonResponse
    {
        $archive->archive($product);

        return ApiResponse::noContent();
    }

    /**
     * Delete a product for good
     *
     * PD1: hard delete, active or archived. Only a product that was never used (no sale,
     * order, purchase, stock, batch, count, review…) can go; otherwise 409
     * `PRODUCT_HAS_HISTORY` and nothing changes (archive it instead). Its variants, barcodes,
     * prices, pictures, empty stock levels, reorder rules, supplier catalog entries and web
     * listing go with it.
     */
    public function forceDestroy(string $productId, DeleteProductPermanently $delete): JsonResponse
    {
        $delete->delete(Product::withTrashed()->findOrFail($productId));

        return ApiResponse::noContent();
    }

    /**
     * Catalog usage
     *
     * Products per category, brand, unit, tax rate and attribute, keyed by record id:
     * `{categories: {<id>: {products, archived}}, brands: …, units: …, tax_rates: …, attributes: …}`.
     * `products` counts the ones not archived; archived ones still keep the record from being deleted.
     * A record no product uses is left out.
     */
    public function catalogUsage(CatalogUsage $usage): JsonResponse
    {
        return ApiResponse::success($usage->get());
    }

    /**
     * Can this product be deleted for good?
     *
     * Asked before the confirmation: `deletable` false comes with the `reason` that keeps it
     * (sales, orders, purchases, stock, kits, reviews or other); it can still be archived.
     * Nothing changes. The delete itself checks again.
     */
    public function forceDestroyCheck(string $productId, DeleteProductPermanently $delete): JsonResponse
    {
        $reason = $delete->blocker(Product::withTrashed()->findOrFail($productId));

        return ApiResponse::success(['deletable' => $reason === null, 'reason' => $reason]);
    }

    public function restore(Request $request, string $productId, ArchiveProduct $archive): JsonResponse
    {
        $product = Product::onlyTrashed()->findOrFail($productId);

        return ApiResponse::success($this->present($request, $archive->restore($product)));
    }

    /**
     * Look up a code
     *
     * Exact barcode, or SKU (case-insensitive). 422 `PRODUCT_NOT_SELLABLE` for archived/inactive items.
     */
    public function lookup(Request $request, FindSellableVariant $find): JsonResponse
    {
        $data = $request->validate(['code' => ['required', 'string', 'max:128']]);
        $variant = $find($data['code']);
        $product = $variant->product->setRelation('variants', collect([$variant->load('barcodes')->loadCount(['components', 'kitUsages'])]));

        return ApiResponse::success($this->present($request, $product, loadVariants: false));
    }

    public function addImage(Request $request, Product $product, ManageProductImages $images): JsonResponse
    {
        $request->validate([
            // Raster formats only: SVG can carry scripts.
            'image' => ['required', 'file', 'image', 'mimes:jpeg,png,webp', 'max:2048', 'dimensions:max_width=4000,max_height=4000'],
        ]);
        $images->add($product, $request->file('image'));

        return ApiResponse::created($this->present($request, $product));
    }

    /**
     * Reorder product images
     *
     * `image_ids`: every image of the product, each once, in the new order; the first becomes
     * the main picture. Anything else is `IMAGE_ORDER_MISMATCH`.
     */
    public function reorderImages(Request $request, Product $product, ManageProductImages $images): JsonResponse
    {
        $data = $request->validate([
            'image_ids' => ['required', 'array', 'max:'.ManageProductImages::MAX_IMAGES],
            'image_ids.*' => ['required', 'uuid', 'distinct'],
        ]);
        $images->reorder($product, $data['image_ids']);

        return ApiResponse::success($this->present($request, $product));
    }

    public function removeImage(Request $request, Product $product, string $imageId, ManageProductImages $images): JsonResponse
    {
        $image = ProductImage::query()->where('product_id', $product->id)->whereKey($imageId)->first()
            ?? throw new NotFoundHttpException;
        $images->remove($product, $image);

        return ApiResponse::success($this->present($request, $product));
    }

    /**
     * Save the variant grid
     *
     * P1a: options and every variant row in one transaction. Rows without an id are matched to
     * existing variants by option values; `opening_stock` of new variants needs
     * `inventory.adjust` and `stock_store_id` (posted as opening stock, note "Variant grid");
     * `compare_at_price` is saved only for users with `online_catalog.manage`.
     */
    public function saveVariants(SaveVariantGridRequest $request, Product $product, SaveVariantGrid $save): JsonResponse
    {
        /** @var TenantUser $user */
        $user = $request->user();
        $product = $save($product, $request->gridData(), $user, (bool) $request->user()?->can('online_catalog.manage'));

        return ApiResponse::success($this->present($request, $product->refresh()));
    }

    /**
     * Save photos by colour
     *
     * P1a: the photo option, its values' ordered product image ids and the options' swatch
     * styles (`color`, `image`, `button`; null removes a style). Values not sent lose their photos.
     */
    public function saveOptionImages(SaveOptionImagesRequest $request, Product $product, SaveOptionImages $save): JsonResponse
    {
        $product = $save($product, $request->optionData());

        return ApiResponse::success($this->present($request, $product->refresh()));
    }

    /**
     * Generate in-store barcodes
     *
     * ST1: an EAN-13 "20" + 10-digit organization sequence + check digit for each variant without
     * a barcode (all of them with `overwrite: true`, replacing their barcodes). At most 500 ids.
     * Returns `[{variant_id, barcode, generated}]` in the given order.
     */
    public function generateBarcodes(Request $request, GenerateBarcodes $generate): JsonResponse
    {
        $data = $request->validate([
            'variant_ids' => ['required', 'array', 'min:1', 'max:'.GenerateBarcodes::MAX_VARIANTS],
            'variant_ids.*' => ['required', 'uuid'],
            'overwrite' => ['sometimes', 'boolean'],
        ]);

        return ApiResponse::success($generate($data['variant_ids'], (bool) ($data['overwrite'] ?? false)));
    }

    /**
     * Label data
     *
     * ST1: one source — `variant_ids[]`, `goods_receipt_id` (received quantities, batches; needs
     * `purchases.view`), `purchase_order_id` (ordered quantities; needs `purchases.view`) or
     * `category_id` (with sub-categories, active products). At most 2 000 products
     * (422 `LABELS_TOO_MANY`). Returns `{shop: {name, currency}, labels: [...]}`. SC7: `store_id`
     * adds each label's `location` (primary location code in that store, or null).
     */
    public function labels(Request $request, LabelData $labels): JsonResponse
    {
        $sources = ['variant_ids', 'goods_receipt_id', 'purchase_order_id', 'category_id'];
        $data = $request->validate([
            'variant_ids' => ['required_without_all:goods_receipt_id,purchase_order_id,category_id', 'array', 'max:'.LabelData::MAX_LABELS],
            'variant_ids.*' => ['required', 'uuid'],
            'goods_receipt_id' => ['sometimes', 'uuid'],
            'purchase_order_id' => ['sometimes', 'uuid'],
            'category_id' => ['sometimes', 'uuid'],
            // SC7: print each variant's primary location in this store on shelf labels.
            'store_id' => ['sometimes', 'uuid'],
        ]);
        if (count(array_intersect_key($data, array_flip($sources))) > 1) {
            throw ValidationException::withMessages(['variant_ids' => ['Choose one source: products, a goods receipt, a purchase order or a category.']]);
        }
        if ((isset($data['goods_receipt_id']) || isset($data['purchase_order_id'])) && ! $request->user()?->can('purchases.view')) {
            throw new AuthorizationException('You may not see purchase documents.');
        }
        /** @var TenantUser $user */
        $user = $request->user();

        return ApiResponse::success($labels($user, $this->tenant->requireOrganization(), $data));
    }

    /**
     * UX2: stock-tracked products that are low (a variant at or below its reorder level, as the
     * stock page counts it) or out (no variant in stock).
     *
     * @param  Builder<Product>  $products
     */
    private function whereStock(Builder $products, TenantUser $user, string $state): void
    {
        $totals = $this->stock->totals($user) ?? throw new AuthorizationException('You may not see stock.');
        $variants = ProductVariant::query()->leftJoinSub($totals, 'on_hand', 'on_hand.variant_id', '=', 'product_variants.id')->select('product_variants.product_id');

        $products->where('track_stock', true);
        if ($state === 'low') {
            $products->whereIn('id', $variants->where('reorder_level', '>', 0)->whereRaw('COALESCE(on_hand.quantity, 0) <= product_variants.reorder_level'));
        } else {
            $products->whereNotIn('id', $variants->where('on_hand.quantity', '>', 0));
        }
    }

    private function present(Request $request, Product $product, bool $loadVariants = true): ProductResource
    {
        if (! $loadVariants) {
            $product->loadMissing('images');

            return ($this->presenter($request, collect([$product])))($product);
        }

        $product->load(['variants' => fn ($q) => $q->withCount(['components', 'kitUsages']), 'variants.barcodes', 'variants.priceTiers', 'variants.branchPrices', 'images', 'optionImages', 'extraCategories']);
        $ids = $product->variants->pluck('id')->all();
        /** @var TenantUser $user */
        $user = $request->user();
        $extras = [
            'compare_at' => $this->webData->compareAtPrices($ids),
            'back_in_stock' => $this->webData->openBackInStockRequests($ids),
            'stock' => $this->stock->levels($user, $ids),
        ];

        return ($this->presenter($request, collect([$product]), $extras))($product);
    }

    /**
     * Builds a ProductResource factory with catalog labels fetched once for the whole page.
     *
     * @param  Collection<int, Product>  $products
     * @return callable(Product): ProductResource
     */
    private function presenter(Request $request, Collection $products, array $extras = []): callable
    {
        $catalog = $this->catalog->describe($this->tenant->requireOrganization(), [
            'categories' => $products->flatMap(fn (Product $p) => [$p->category_id, ...$p->extraCategories->pluck('category_id')])->filter()->all(),
            'brands' => $products->pluck('brand_id')->filter()->all(),
            'units' => $products->pluck('unit_id')->filter()->all(),
            'tax_rates' => $products->pluck('tax_rate_id')->filter()->all(),
        ]);
        $withCost = (bool) $request->user()?->can('products.view_cost');

        return fn (Product $product) => new ProductResource($product, $catalog, $withCost, $extras);
    }
}
