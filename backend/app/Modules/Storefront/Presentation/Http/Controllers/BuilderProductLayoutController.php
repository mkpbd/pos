<?php

namespace App\Modules\Storefront\Presentation\Http\Controllers;

use App\Modules\OnlineCatalog\Application\Contracts\StorefrontCatalog;
use App\Modules\Reviews\Application\Contracts\ReviewShowcase;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Storefront\Application\Builder\BuilderPreviewLocale;
use App\Modules\Storefront\Application\Builder\StartProductLayout;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Presentation\Http\Support\BuilderPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * B22b: the product page layout — start it from today's product page, and the product the
 * builder's canvas previews it with.
 */
class BuilderProductLayoutController
{
    /** The store's reviews page size and the longest review body (as written by shoppers). */
    private const REVIEWS_PER_PAGE = 10;

    private const REVIEW_BODY_MAX = 2000;

    /** "Recently viewed" in the editor: this many stand-in products. */
    private const SAMPLE_PRODUCTS = 8;

    /**
     * Start the product page layout from the current layout
     *
     * `{target?: {type: category|product, id}}` — the draft of `product_layout` (all products) or
     * of its version for that category / product, reproducing today's product page with the
     * published product zones for that target copied into their places (StartProductLayout).
     * 201 with the document (as GET /documents/{id}, `preview_product` included); 409
     * DOCUMENT_EXISTS when that layout exists (open it instead); 422 ZONE_TARGET_NOT_FOUND for
     * another organization's or an unknown category / product; 422 ZONE_VERSION_LIMIT beyond the
     * versions allowance (shared with the product zones). Audited (`from: current`).
     */
    public function start(Request $request, StartProductLayout $start): JsonResponse
    {
        $data = $request->validate([
            'target' => ['sometimes', 'nullable', 'array'],
            'target.type' => ['required_with:target', Rule::in([BuilderDocument::TARGET_CATEGORY, BuilderDocument::TARGET_PRODUCT])],
            'target.id' => ['required_with:target', 'uuid'],
        ]);
        $document = $start(isset($data['target']) ? ['type' => $data['target']['type'], 'id' => $data['target']['id']] : null)->load('publishedVersion');

        return ApiResponse::created(BuilderPresenter::document($document) + ['preview_product' => BuilderPresenter::previewProduct($document)]);
    }

    /**
     * Preview product
     *
     * `?slug=&lang=` — the product page of one of the organization's products (drafts, scheduled
     * and ended listings too) exactly as GET /store/products/{slug}?preview=draft answers staff:
     * the product detail with `zones` and `layout` resolved over the builder drafts. For the
     * builder canvas, which runs on the admin origin. 404 for an unknown slug (another
     * organization's included).
     */
    public function previewProduct(Request $request, StorefrontCatalog $catalog, BuilderPreviewLocale $locale): JsonResponse
    {
        $slug = $request->validate(['slug' => ['required', 'string', 'regex:/^[A-Za-z0-9-]{1,120}$/']])['slug'];

        return ApiResponse::success($locale->using($request->query('lang'), fn () => $catalog->previewProductPage($slug)))
            ->header('Cache-Control', 'no-store, private');
    }

    /**
     * Preview product: what its product page widgets show
     *
     * B23a: for the builder canvas (admin origin), the data the store's product page widgets load
     * for one of the organization's products, so the editor shows them filled in:
     * - `related` (`?slug=&lang=`): `{related, frequently_bought, frequently_bought_source}` as
     *   GET /store/products/{slug}/related answers staff (unpublished listings included); 404 for
     *   an unknown slug (another organization's included);
     * - `recently-viewed` (`?slug=&lang=`): `{products, sample: true}` — the editor has no shopper
     *   history, so up to 8 of the newest live products (not this one) stand in;
     * - `reviews` (`?product=<id>`): `{data, summary}` — the first page of approved reviews, newest
     *   first (`{id, rating, title, body, author, created_at, verified}`) and the rating summary
     *   `{average, count, distribution}`, as GET /store/products/{slug}/reviews; 404 for another
     *   organization's or an unknown product.
     */
    public function previewWidgets(Request $request, string $part, StorefrontCatalog $catalog, ReviewShowcase $reviews, BuilderPreviewLocale $locale): JsonResponse
    {
        if ($part === 'reviews') {
            $productId = strtolower($request->validate(['product' => ['required', 'uuid']])['product']);
            if ($catalog->existing('product', [$productId]) === []) {
                throw new NotFoundHttpException;
            }
            $rows = array_map(fn (array $row) => [
                'id' => $row['id'], 'rating' => $row['rating'], 'title' => $row['title'], 'body' => $row['body'],
                'author' => $row['author'], 'created_at' => $row['created_at'], 'verified' => true,
            ], $reviews->approved([$productId], 1, 'latest', self::REVIEWS_PER_PAGE, self::REVIEW_BODY_MAX));
            $distribution = $reviews->ratingCounts([$productId]);
            $count = array_sum($distribution);
            $sum = array_sum(array_map(fn (string $stars, int $n) => (int) $stars * $n, array_keys($distribution), $distribution));
            $summary = ['average' => $count === 0 ? null : Decimal::div((string) $sum, (string) $count, 1), 'count' => $count, 'distribution' => $distribution];

            return ApiResponse::success(['data' => $rows, 'summary' => $summary])->header('Cache-Control', 'no-store, private');
        }

        $slug = $request->validate(['slug' => ['required', 'string', 'regex:/^[A-Za-z0-9-]{1,120}$/']])['slug'];
        $data = $locale->using($request->query('lang'), fn () => $part === 'related'
            ? $catalog->previewRelated($slug)
            : ['products' => array_values(array_slice(array_filter(
                $catalog->sourceProductCards('new_arrivals', null, self::SAMPLE_PRODUCTS + 1),
                fn (array $card) => ($card['slug'] ?? null) !== $slug,
            ), 0, self::SAMPLE_PRODUCTS)), 'sample' => true]);

        return ApiResponse::success($data)->header('Cache-Control', 'no-store, private');
    }
}
