<?php

namespace App\Modules\OnlineCatalog\Application\Contracts;

use Carbon\CarbonImmutable;
use DateTimeInterface;

/**
 * What the Storefront module (menus, homepage sections, HTML shell) may ask the online
 * catalog. Everything is scoped to the organization in the tenant context; "visible"
 * means a category/brand with a visible listing and an active record, "live" a published
 * listing inside its schedule of an active product.
 */
interface StorefrontCatalog
{
    public const PRODUCT_SOURCES = ['featured', 'new_arrivals', 'best_sellers', 'on_sale', 'category'];

    /**
     * Product cards of live products in the given order; others are dropped.
     *
     * @param  list<string>  $productIds
     * @return list<array<string, mixed>>
     */
    public function productCards(array $productIds): array;

    /**
     * Product cards for a homepage source (one of PRODUCT_SOURCES).
     *
     * @return list<array<string, mixed>>
     */
    public function sourceProductCards(string $source, ?string $categoryId, int $limit): array;

    /**
     * Hot deals (E8b): cards of live products whose shown promotion is a live countdown
     * promotion ($promotionId only, or any), featured order, at most $limit.
     *
     * @return list<array<string, mixed>>
     */
    public function hotDealCards(?string $promotionId, int $limit): array;

    /**
     * Visible categories for a strip: the given ones in order, or the top level for null.
     *
     * @param  list<string>|null  $categoryIds
     * @return list<array{slug: string, name: string, url: string, image: ?array<string, mixed>, product_count: int}>
     */
    public function categoryStrip(?array $categoryIds, int $limit): array;

    /**
     * Visible brands for a strip: the given ones in order, or all by name for null.
     *
     * @param  list<string>|null  $brandIds
     * @return list<array{slug: string, name: string, url: string, logo: ?array<string, mixed>}>
     */
    public function brandStrip(?array $brandIds, int $limit): array;

    /**
     * @param  list<string>  $categoryIds
     * @return array<string, array{slug: string, name: string}> visible ones keyed by id
     */
    public function visibleCategories(array $categoryIds): array;

    /**
     * @param  list<string>  $brandIds
     * @return array<string, array{slug: string, name: string}> visible ones keyed by id
     */
    public function visibleBrands(array $brandIds): array;

    /**
     * The ids that exist in the organization (products: not archived), for validating
     * references kept outside foreign keys.
     *
     * @param  'product'|'category'|'brand'  $type
     * @param  list<string>  $ids
     * @return list<string>
     */
    public function existing(string $type, array $ids): array;

    /**
     * Link-picker data: every category (tree order) and brand with its storefront path,
     * null while it has no visible listing.
     *
     * @return array{
     *   categories: list<array{id: string, name: string, url: ?string, parent_id: ?string, depth: int}>,
     *   brands: list<array{id: string, name: string, url: ?string}>
     * }
     */
    public function linkTargets(): array;

    /**
     * Admin display data of hand-picked records (archived products excluded), keyed by id.
     *
     * @param  'product'|'category'|'brand'  $type
     * @param  list<string>  $ids
     * @return array<string, array{id: string, name: string, image_url: ?string}>
     */
    public function itemSummaries(string $type, array $ids): array;

    /**
     * What the cart needs to price and show its lines, keyed by variant id (variants of other
     * organizations or unknown ids are left out; archived products/variants are included as
     * not purchasable). `purchasable` = live listing, active product, active variant.
     * `brand_id` / `category_id` feed the promotion rules (E8b).
     * `max_quantity` is the sellable on-hand quantity at the fulfilment store for stock-tracked
     * products (no fulfilment store = nothing on hand), null when stock is not tracked.
     *
     * @param  list<string>  $variantIds
     * @return array<string, array{
     *   variant_id: string, product_id: string, brand_id: ?string, category_id: ?string, extra_category_ids: list<string>, product_slug: ?string, product_name: string,
     *   variant_name: ?string, option_values: array<string, string>, sku: string,
     *   image: ?array{url: string, alt: string}, price: string, compare_at_price: ?string,
     *   purchasable: bool, in_stock: bool, max_quantity: ?string, allow_decimal: bool, tax_rate: string
     * }>
     */
    public function variantsForCart(array $variantIds): array;

    /**
     * The id of the live product at a storefront address (case-insensitive slug), or null.
     */
    public function liveProductId(string $slug): ?string;

    /**
     * Display data of products (archived ones included, other organizations' left out) keyed
     * by id: name, first image and the storefront slug while the product is live (else null).
     * Used for review lists (E9).
     *
     * @param  list<string>  $productIds
     * @return array<string, array{id: string, name: string, slug: ?string, image_url: ?string}>
     */
    public function productSummaries(array $productIds): array;

    /**
     * Search metadata for the HTML shell, or null when the page does not exist: title,
     * description (SEO description or a plain-text excerpt ≤ 160), first image, name and
     * breadcrumbs (categories, brands); products add `product`, the schema.org data
     * (ProductPage::structuredData) — E12.
     *
     * @param  'category'|'brand'|'product'  $type
     * @return array{title: string, description: ?string, image_url: ?string, name: string, breadcrumbs: list<array{name: string, url: string}>, product?: array<string, mixed>}|null
     */
    public function pageMeta(string $type, string $slug): ?array;

    /**
     * The next instant a listing schedule or a live automatic promotion starts or ends, or
     * null: cached storefront pages showing products expire then (E12).
     */
    public function nextScheduledChange(): ?CarbonImmutable;

    /**
     * Sitemap entries (E12), each by slug: live products with their last change and first
     * image (site-relative URL), visible categories and visible brands.
     *
     * @param  'product'|'category'|'brand'  $type
     * @return list<array{slug: string, updated_at: ?DateTimeInterface, image_url?: ?string, name?: string}>
     */
    public function sitemapEntries(string $type): array;

    /**
     * B4: the slug of the live product whose listing changed last, or null when nothing is on
     * sale online (the store builder previews the product page zone on it). P1b: with
     * `$categoryId`, only products of that category and its subcategories (a category-targeted
     * product zone); an unknown category gives null.
     */
    public function latestProductSlug(?string $categoryId = null): ?string;

    /**
     * B6: product page objects (exactly what GET /store/products/{slug} returns) keyed by
     * product id, in the given order. Live products only; `$preview` also opens drafts,
     * scheduled and ended listings (with `preview_state`, as the staff product preview does).
     * Other organizations' and unknown ids are left out. P1b: without what only the product
     * page itself shows — `delivery`, `zones` (a zone could otherwise hold itself), B22b `layout`
     * and `questions_count`; `video` and `badges` are included.
     *
     * @param  list<string>  $productIds
     * @return array<string, array<string, mixed>>
     */
    public function productDetails(array $productIds, bool $preview = false): array;

    /**
     * B22b: the product page of any of the organization's products (drafts, scheduled and ended
     * listings too) exactly as GET /store/products/{slug}?preview=draft answers staff — with
     * `zones` and `layout` over the builder drafts — for the store builder's canvas. Unknown
     * slugs (another organization's included) throw ModelNotFoundException.
     *
     * @return array<string, mixed>
     */
    public function previewProductPage(string $slug): array;

    /**
     * B23a: the related and frequently-bought-together products of any of the organization's
     * products (as GET /store/products/{slug}/related answers staff with `?preview=1`) — for the
     * store builder's canvas. Unknown slugs (another organization's included) throw
     * ModelNotFoundException.
     *
     * @return array{related: list<array<string, mixed>>, frequently_bought: list<array<string, mixed>>, frequently_bought_source: ?string}
     */
    public function previewRelated(string $slug): array;

    /**
     * B22b: the categories a product page resolves builder versions with — a product's category
     * and its ancestors, or a category and its ancestors (nearest first); [] when unknown or
     * without a category.
     *
     * @param  'product'|'category'  $type
     * @return list<string>
     */
    public function categoryChain(string $type, string $id): array;

    /**
     * B8a: ids of the live products (on sale online now), for restricting other modules'
     * records (reviews) to products the storefront shows.
     *
     * @return list<string>
     */
    public function liveProductIds(): array;

    /**
     * B14: a visible category or brand by id or slug — or, for null, the one with the most live
     * products — for the store builder's sample page: `{id, slug, name, description (plain
     * text), product_count}`; null when there is none.
     *
     * @param  'category'|'brand'  $type
     * @return array{id: string, slug: string, name: string, description: ?string, product_count: int}|null
     */
    public function pageSample(string $type, ?string $idOrSlug): ?array;

    /**
     * CAT1: exactly what GET /store/categories/{slug} or GET /store/brands/{slug} answers — the
     * record a listing page's header draws (banner, description, breadcrumbs, subcategories; a
     * brand's logo) — for the store builder's sample page. An unknown slug throws
     * ModelNotFoundException.
     *
     * @param  'category'|'brand'  $type
     * @return array<string, mixed>
     */
    public function pageRecord(string $type, string $slug): array;

    /**
     * B14: exactly what GET /store/products answers for these (validated) parameters —
     * `{data, meta, facets, context}` (an unknown `category` throws ModelNotFoundException).
     *
     * @param  array<string, mixed>  $params
     * @return array{data: list<array<string, mixed>>, meta: array<string, int>, facets: array<string, mixed>, context: array<string, mixed>}
     */
    public function listing(array $params): array;

    /**
     * B16: how a store builder page file names catalogue records (no ids): products by SKU (the
     * first variant's) and web address, categories and brands by web address — keyed by id; ids
     * that are not the organization's are absent. `slug` is null without a web listing.
     *
     * @param  'product'|'category'|'brand'  $type
     * @param  list<string>  $ids
     * @return array<string, array{sku: ?string, slug: ?string, name: string}>
     */
    public function portableReferences(string $type, array $ids): array;

    /**
     * B16: the organization's record a page file refers to — a product by SKU, then by web
     * address; a category or brand by web address, then by name (case-insensitive). Null when
     * there is none.
     *
     * @param  'product'|'category'|'brand'  $type
     */
    public function findPortable(string $type, ?string $sku, ?string $slug, ?string $name): ?string;
}
