<?php

namespace App\Modules\Storefront\Presentation\Http\Controllers;

use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Storefront\Application\Builder\BuilderPreviewLinks;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Presentation\Http\Support\BuilderPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * B22c: "Preview on your phone" — share links of a builder document's draft.
 */
class BuilderPreviewLinkController
{
    /**
     * Create a phone preview link
     *
     * 201 `{url, expires_at}`: the document's place on the store — its `preview_url` (home `/`, a
     * landing `/p/<slug>` or CMS page `/pages/<slug>`, the header / footer on the home page, the
     * listing zones on `/shop`, a product zone or the product page layout on a matching product, a
     * store page template on a page of its kind, a popup over the home page) with
     * `&preview_token=<token>` added. Anyone with the link sees this document's draft for 24 hours
     * without signing in; B23a: clicking on through the store keeps the token, and every other
     * page of this store shows its draft too (popups other than this one stay live; another
     * store's drafts never; pages are noindex, canonical / og:url without the token). At most 5 live links
     * per document (the oldest are revoked first). The token is shown only here. 422
     * PREVIEW_UNAVAILABLE when the document has no place on the store (no store domain, a global
     * section, a product zone with no live product to show it on). Audited without the token.
     */
    public function store(Request $request, BuilderDocument $document, BuilderPreviewLinks $links): JsonResponse
    {
        $base = BuilderPresenter::summary($document->loadMissing('publishedVersion'))['preview_url'];
        if (! is_string($base)) {
            return ApiResponse::error('PREVIEW_UNAVAILABLE', 'This design has no page on the store to preview it on.', 422);
        }
        $userId = $request->user()?->getAuthIdentifier();
        $link = $links->create($document, is_string($userId) ? $userId : null);

        return ApiResponse::created([
            'url' => $base.'&preview_token='.$link['token'],
            'expires_at' => $link['expires_at']->toIso8601String(),
        ]);
    }

    /**
     * Stop all phone preview links
     *
     * Revokes every live link of the document: `{revoked}` (how many). Audited.
     */
    public function destroy(BuilderDocument $document, BuilderPreviewLinks $links): JsonResponse
    {
        return ApiResponse::success(['revoked' => $links->revokeAll($document)]);
    }
}
