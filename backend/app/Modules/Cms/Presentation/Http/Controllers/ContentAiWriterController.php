<?php

namespace App\Modules\Cms\Presentation\Http\Controllers;

use App\Modules\Cms\Application\Ai\WriteContentTexts;
use App\Modules\Cms\Presentation\Http\Requests\WriteContentTextsRequest;
use App\Modules\Shared\Application\Support\StaffActor;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;

/**
 * CE3: AI help in the page and blog editors.
 */
class ContentAiWriterController
{
    /**
     * Write, improve or translate a page text with AI
     *
     * `{task: write|improve|translate, language?: en|bn (write, improve), title? (≤ 160), brief?
     * (≤ 1000, write), html? (improve, translate), excerpt?, seo_title?, seo_description? (translate), tone?:
     * friendly|formal|simple, length?: short|medium|long (write)}`. write / improve → `{html}`
     * (sanitized; improve keeps pictures, buttons and boxes and rewrites the words only);
     * translate → the Bangla of each field sent (`title`, `excerpt`, `html`, `seo_title`, `seo_description`).
     * Nothing is saved. 422 NOTHING_TO_WRITE, TEXT_TOO_LONG_FOR_AI (over 200 pieces or 20 000
     * characters), AI_UNAVAILABLE (`details.reason`: disabled | budget_exceeded | unavailable |
     * refused | empty | invalid). Counts against the monthly AI budget (feature `content_writer`).
     */
    public function __invoke(WriteContentTextsRequest $request, WriteContentTexts $write): JsonResponse
    {
        return ApiResponse::success($write($request->validated(), StaffActor::id()));
    }
}
