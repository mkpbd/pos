<?php

namespace App\Modules\Storefront\Presentation\Http\Controllers;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Storefront\Application\Builder\AppPageDesigns;
use App\Modules\Storefront\Application\Builder\BuilderAccess;
use App\Modules\Storefront\Presentation\Http\Support\BuilderPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\App;

/**
 * U1: designs of application (admin) pages. They are edited, published and restored as any builder
 * document (`/storefront/builder/documents`, kind `app`); here are the list of pages for the
 * designer and the published design a page is drawn with.
 */
class AppDesignController
{
    /**
     * Pages that can be designed
     *
     * The pages of the application the signed-in user may open and design: `[{page, title, route,
     * document: summary|null}]` (`document` as in the builder's documents list; null = no design
     * yet). Needs app_design.manage. 404 APP_DESIGNS_OFF when the server has them switched off.
     */
    public function index(Request $request, AppPageDesigns $designs): JsonResponse
    {
        if (! BuilderAccess::enabled()) {
            throw new BusinessRuleViolation('APP_DESIGNS_OFF', 'Page designs are switched off on this server.', [], 404);
        }

        return ApiResponse::success(array_map(
            fn (array $page) => ['document' => $page['document'] === null ? null : BuilderPresenter::summary($page['document'])] + $page,
            $designs->pages($request->user()),
        ));
    }

    /**
     * The published design of a page
     *
     * For any signed-in staff member of the organization: the render payload (`document`,
     * `sections`, `device_order`, `media`) in the language `lang` (default: theirs). Layout, words
     * and pictures only — what the page shows still comes from the page's own, permission-checked
     * requests. 404 NO_APP_DESIGN when the page has none.
     */
    public function show(Request $request, string $page, AppPageDesigns $designs): JsonResponse
    {
        $lang = $request->query('lang');
        $design = $designs->render($page, is_string($lang) ? $lang : App::getLocale());
        if ($design === null) {
            throw new BusinessRuleViolation('NO_APP_DESIGN', 'This page has no published design.', ['page' => $page], 404);
        }

        return ApiResponse::success($design)->header('Cache-Control', 'no-store, private');
    }
}
