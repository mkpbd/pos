<?php

namespace App\Modules\Cms\Presentation\Http\Controllers;

use App\Modules\Cms\Application\Actions\SavePage;
use App\Modules\Cms\Domain\PageSlug;
use App\Modules\Cms\Domain\PageStatus;
use App\Modules\Cms\Domain\PageTemplate;
use App\Modules\Cms\Infrastructure\Models\CmsPage;
use App\Modules\Cms\Presentation\Http\Support\CmsPresenter;
use App\Modules\Shared\Application\Support\TranslationInput;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Shared\Infrastructure\Validation\TenantUnique;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Validation\Rule;

class PageController
{
    /**
     * List content pages
     *
     * `?search=` matches title and slug; `?status=draft|published`. Bodies are omitted.
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate(['status' => ['sometimes', Rule::enum(PageStatus::class)]]);

        return ApiResponse::paginated(
            ListQuery::paginate(
                CmsPage::query()->when($request->query('status'), fn (Builder $q, string $status) => $q->where('status', $status)),
                $request,
                ['title', 'slug', 'updated_at', 'created_at'],
                ['title', 'slug'],
                'title',
            ),
            fn (CmsPage $p) => new JsonResource(CmsPresenter::page($p, false)),
        );
    }

    /**
     * Get a page
     *
     * RP: `html_mode` (written as HTML code); `custom_css` (the page's own CSS) only for holders of
     * storefront.custom_css, `has_custom_css` for everyone.
     */
    public function show(Request $request, CmsPage $page): JsonResponse
    {
        return ApiResponse::success(CmsPresenter::page($page, true, $this->mayEditCss($request)));
    }

    /**
     * Create a page
     *
     * The body is sanitized (formatting, links, tables and images from the media library only).
     * Publishing without `published_at` publishes immediately; a future date schedules the page.
     * RP CP1: `html_mode: true` — the body is HTML code, sanitized with a wider list (layout
     * elements, `class` / `id` / `style`, no scripts, styles, frames, forms or event handlers);
     * switching the mode or changing an HTML-mode body needs storefront.custom_html (403
     * `CUSTOM_HTML_FORBIDDEN`). CP2: `custom_css` needs storefront.custom_css to change (403
     * `CUSTOM_CSS_FORBIDDEN`); 422 `CUSTOM_CSS_REJECTED` for CSS the store cannot hold (the theme's
     * rules, plus every `{` needs its `}`).
     */
    public function store(Request $request, SavePage $save): JsonResponse
    {
        $page = $save->save(new CmsPage, $request->validate($this->rules(null)), $this->mayEditHtml($request), $this->mayEditCss($request));

        return ApiResponse::created(CmsPresenter::page($page, true, $this->mayEditCss($request)));
    }

    /**
     * Update a page
     *
     * Partial; the same rules as creating (RP: `html_mode`, `custom_css` and their permissions).
     */
    public function update(Request $request, CmsPage $page, SavePage $save): JsonResponse
    {
        $page = $save->save($page, $request->validate($this->rules($page)), $this->mayEditHtml($request), $this->mayEditCss($request));

        return ApiResponse::success(CmsPresenter::page($page, true, $this->mayEditCss($request)));
    }

    private function mayEditHtml(Request $request): bool
    {
        return (bool) $request->user()?->can('storefront.custom_html');
    }

    private function mayEditCss(Request $request): bool
    {
        return (bool) $request->user()?->can('storefront.custom_css');
    }

    /**
     * Delete a page
     *
     * B22a: its store builder design (versions, schedules, reviews, comments) is deleted with it;
     * 200 `{design_removed: bool}`. 422 IN_USE while a menu links to it; 423 DOCUMENT_LOCKED while
     * someone else is editing its design.
     */
    public function destroy(CmsPage $page, SavePage $save): JsonResponse
    {
        return ApiResponse::success(['design_removed' => $save->delete($page)]);
    }

    /**
     * @return array<string, mixed>
     */
    private function rules(?CmsPage $page): array
    {
        $required = $page === null ? 'required' : 'sometimes';

        return [
            'slug' => [$required, 'string', 'max:'.PageSlug::MAX_LENGTH, 'regex:'.PageSlug::PATTERN,
                (new TenantUnique('cms_pages', 'slug', $page?->id, softDeletes: true))->withMessage('Another page already uses this address.')],
            'title' => [$required, 'string', 'max:160'],
            'body_html' => ['sometimes', 'nullable', 'string', 'max:200000'],
            'template' => ['sometimes', Rule::enum(PageTemplate::class)],
            'status' => ['sometimes', Rule::enum(PageStatus::class)],
            'published_at' => ['sometimes', 'nullable', 'date'],
            'seo_title' => ['sometimes', 'nullable', 'string', 'max:160'],
            'seo_description' => ['sometimes', 'nullable', 'string', 'max:300'],
            'html_mode' => ['sometimes', 'boolean'],
            // The byte limit is CustomCssPolicy's (CUSTOM_CSS_REJECTED); this only bounds the request.
            'custom_css' => ['sometimes', 'nullable', 'string', 'max:40000'],
            // E12b: {bn: {title, body_html, seo_title, seo_description}} (partial; blank removes).
            ...TranslationInput::rules(SavePage::TRANSLATABLE),
        ];
    }
}
