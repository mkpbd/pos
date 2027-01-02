<?php

namespace App\Modules\Storefront\Presentation\Http\Controllers;

use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Storefront\Application\Queries\StorefrontShopGroups;
use Illuminate\Http\JsonResponse;

class StoreShopGroupsController
{
    /**
     * Product groups of the shop page
     *
     * Public. The groups above the full product list (SGP1), in order: `{groups: [{id, title,
     * subtitle, view_all_url, products}]}`, products as in `GET /store/products`. Groups that are
     * switched off, out of schedule or without products are left out. Weak `ETag` +
     * `If-None-Match` (304) and `Cache-Control: public, max-age=60, stale-while-revalidate=300`.
     */
    public function __invoke(StorefrontShopGroups $groups): JsonResponse
    {
        return ApiResponse::success($groups->build());
    }
}
