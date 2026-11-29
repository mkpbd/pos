<?php

namespace App\Modules\Storefront\Presentation\Http\Controllers;

use App\Modules\OnlineCatalog\Application\Contracts\StorefrontCatalog;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Storefront\Application\Builder\BuilderPreviewLocale;
use App\Modules\Storefront\Application\Builder\StartProductLayout;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Presentation\Http\Support\BuilderPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * B22b: the product page layout — start it from today's product page, and the product the
 * builder's canvas previews it with.
 */
class BuilderProductLayoutController
{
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
}
