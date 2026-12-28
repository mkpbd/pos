<?php

namespace App\Modules\Storefront\Presentation\Http\Controllers;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Storefront\Application\Builder\BuilderAccess;
use App\Modules\Storefront\Application\Builder\ManageAppStyles;
use App\Modules\Storefront\Domain\Builder\AppStyleSchema;
use App\Modules\Storefront\Presentation\Http\Support\BuilderPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * U7: the admin styles (colours, corners, font, the looks of buttons, fields, cards and tables) —
 * a draft with a revision, published to a new version. app_design.manage edits, app_design.publish
 * publishes. What is live comes to everybody with the session (`app_styles` of GET /auth/me).
 * 404 APP_DESIGNS_OFF when the server has page designs switched off.
 */
class AppStylesController
{
    public function __construct(private readonly ManageAppStyles $styles)
    {
        if (! BuilderAccess::enabled()) {
            throw new BusinessRuleViolation('APP_DESIGNS_OFF', 'Page designs are switched off on this server.', [], 404);
        }
    }

    /**
     * The admin styles
     *
     * `{settings, draft_revision, has_unpublished_changes, draft_updated_at, published: {number,
     * published_at}|null}`; before the first save the look as built at revision 0.
     */
    public function show(): JsonResponse
    {
        return $this->payload();
    }

    /**
     * Save the draft
     *
     * `{revision, settings}` with the whole document (AppStyleSchema). A stale revision is 409
     * DRAFT_CONFLICT with `details.revision`. Nobody else sees it before it is published.
     */
    public function save(Request $request): JsonResponse
    {
        $data = $request->validate(['revision' => ['required', 'integer', 'min:0'], 'settings' => ['required', 'array:'.implode(',', array_keys(AppStyleSchema::defaults()))], ...AppStyleSchema::rules('settings.')]);
        $this->styles->saveDraft((int) $data['revision'], $data['settings']);

        return $this->payload();
    }

    /**
     * Publish the draft
     *
     * `{revision}`. 422 STYLE_UNREADABLE (`details.problems`, by path) when words could not be read.
     */
    public function publish(Request $request): JsonResponse
    {
        $this->styles->publish($this->revision($request));

        return $this->payload();
    }

    /**
     * Put the draft back to what is live
     */
    public function discard(Request $request): JsonResponse
    {
        $this->styles->discard($this->revision($request));

        return $this->payload();
    }

    /**
     * Published versions, newest first
     */
    public function versions(): JsonResponse
    {
        return ApiResponse::success(BuilderPresenter::versions($this->styles->versions()));
    }

    /**
     * Copy a version into the draft
     */
    public function restore(Request $request, string $version): JsonResponse
    {
        $this->styles->restore($this->revision($request), $version);

        return $this->payload();
    }

    private function revision(Request $request): int
    {
        return (int) $request->validate(['revision' => ['required', 'integer', 'min:0']])['revision'];
    }

    private function payload(): JsonResponse
    {
        ['document' => $document, 'settings' => $settings, 'has_unpublished_changes' => $changed] = $this->styles->state();
        $published = $document?->publishedVersion;

        return ApiResponse::success([
            'settings' => $settings,
            'draft_revision' => $document->draft_revision ?? 0,
            'has_unpublished_changes' => $changed,
            'draft_updated_at' => $document?->draft_updated_at?->toIso8601String(),
            'published' => $published === null ? null : ['number' => $published->number, 'published_at' => $published->published_at?->toIso8601String()],
        ])->header('Cache-Control', 'no-store, private');
    }
}
