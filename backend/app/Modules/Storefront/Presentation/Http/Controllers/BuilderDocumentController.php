<?php

namespace App\Modules\Storefront\Presentation\Http\Controllers;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Storefront\Application\Builder\BuilderCanvasContext;
use App\Modules\Storefront\Application\Builder\BuilderPageCheck;
use App\Modules\Storefront\Application\Builder\BuilderPages;
use App\Modules\Storefront\Application\Builder\BuilderPreviewLocale;
use App\Modules\Storefront\Application\Builder\BuilderSampleContext;
use App\Modules\Storefront\Application\Builder\Collaboration\BuilderEditSessions;
use App\Modules\Storefront\Application\Builder\CopyBuilderSection;
use App\Modules\Storefront\Application\Builder\DuplicateBuilderPage;
use App\Modules\Storefront\Application\Builder\EditBuilderBanner;
use App\Modules\Storefront\Application\Builder\ManageBuilderDocuments;
use App\Modules\Storefront\Application\Builder\Publishing\BuilderPublishSchedules;
use App\Modules\Storefront\Application\Builder\ResolveBuilderElements;
use App\Modules\Storefront\Application\Builder\UnpublishStorePage;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Infrastructure\Models\Banner;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Infrastructure\Models\BuilderVersion;
use App\Modules\Storefront\Presentation\Http\Requests\BannerRules;
use App\Modules\Storefront\Presentation\Http\Requests\CopyBuilderSectionRequest;
use App\Modules\Storefront\Presentation\Http\Requests\CreateBuilderDocumentRequest;
use App\Modules\Storefront\Presentation\Http\Requests\ResolveBuilderElementsRequest;
use App\Modules\Storefront\Presentation\Http\Requests\SaveBuilderDraftRequest;
use App\Modules\Storefront\Presentation\Http\Support\BuilderPresenter;
use App\Modules\Storefront\Presentation\Http\Support\ContentPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;

/**
 * Store builder documents (B1): pages with a draft, immutable published versions, discard
 * and restore; B2 adds rename, the editor's canvas context and the canvas resolver for unsaved
 * elements. Reading needs storefront.view, editing (and resolving) storefront.manage,
 * publishing also storefront.publish. B4: CMS page designs, the header, the footer and the
 * shop / product zones are documents too; custom HTML needs storefront.custom_html.
 */
class BuilderDocumentController
{
    /**
     * List builder documents
     *
     * Each with its draft revision, whether the draft differs from the live version, the
     * published version (or null), its `path` on the store (`/`, `/p/<slug>`, B4: `/pages/<slug>`
     * for a CMS page design, null for the header, footer and zones), `cms_page` (`{id, title,
     * slug, status, template}` of a CMS page design, else null) and `preview_url` (the draft on
     * the store's primary domain; null without a domain or path).
     */
    public function index(): JsonResponse
    {
        // B9: global sections have their own list (GET /storefront/builder/globals).
        return ApiResponse::success(BuilderPresenter::summaries(BuilderDocument::query()->builder()->where('kind', '!=', BuilderDocument::KIND_GLOBAL)
            ->with('publishedVersion')->orderBy('kind')->orderBy('key')->get()));
    }

    /**
     * List global sections
     *
     * B9: every global section (by title) — the document summary (with `context`: page | header
     * | footer) plus `usage_count` and `used_in` `[{id, title, kind, key}]`: the documents whose
     * draft or live version shows it.
     */
    public function globals(): JsonResponse
    {
        return ApiResponse::success(BuilderPresenter::globals(BuilderDocument::query()->where('kind', BuilderDocument::KIND_GLOBAL)
            ->with('publishedVersion')->orderBy('title')->orderBy('id')->get()));
    }

    /**
     * Create a builder document
     *
     * `kind` + `key`: page — `home` (once), `landing:<slug>` or (B4) `cms:<content page id>`;
     * header — `header`; footer — `footer`; zone — `zone:listing.top`, `zone:listing.bottom`,
     * `zone:product.after`; P1b: `zone:product.below_price`, `zone:product.bottom`, and a product
     * zone's version for a category or a product — `zone:<product zone>@category:<id>` /
     * `@product:<id>` (422 ZONE_TARGET_NOT_FOUND when the category or product is not this
     * organization's; 422 ZONE_VERSION_LIMIT beyond 100 versions). One per key (409 DOCUMENT_EXISTS). `from`: `blank`, `homepage`
     * (home: the current homepage sections), `cms` (a content page: its title, body and FAQ list
     * or contact form; 422 CMS_PAGE_NOT_FOUND for an unknown page), `current` (header / footer:
     * today's default layout with the store's menus). B8b: popup — `{kind: popup, title,
     * template?}` (no key: the server makes `popup:<uuid>`; blank with the default settings, or a
     * built-in popup template), created switched off. B9: global section — `{kind: global, title,
     * context: page|header|footer, from?: blank|section, section?}` (no key: the server makes
     * `global:<uuid>`; blank = one empty section; `section` = a section from a draft, validated
     * as the global's content in that context). U1: the design of an application page — `{kind: app,
     * key: app:<page>, title, from?: blank|starter}` (starter = the page as it is today); needs
     * app_design.manage and the page's own permission instead of storefront.manage.
     */
    public function store(CreateBuilderDocumentRequest $request, ManageBuilderDocuments $documents): JsonResponse
    {
        return ApiResponse::created(BuilderPresenter::document($documents->create($request->validated())->load('publishedVersion')));
    }

    /**
     * Duplicate a page
     *
     * PB1: `{title, key}` (`landing:<slug>`) — a new campaign page whose draft is a copy of this
     * page's current draft (the home page, a campaign page or a content page design). Never
     * published; the source is unchanged. A/B tests in the copy become drafts; custom HTML is left
     * out without storefront.custom_html; parts a campaign page cannot hold are left out. →
     * 201 `{document: summary, dropped_elements: [{type, count}]}`. 422 NOT_COPYABLE (other
     * kinds), 409 DOCUMENT_EXISTS (address taken).
     *
     * PB6: a popup or bar too — `{title}` only (the server makes the key); the copy is a new
     * popup with the same settings, switched off and unpublished. PB7: a global section the same
     * way — a new global section for the same place, unpublished and used by no page.
     */
    public function duplicate(Request $request, BuilderDocument $document, DuplicateBuilderPage $duplicate): JsonResponse
    {
        $serverKey = in_array($document->kind, [BuilderDocument::KIND_POPUP, BuilderDocument::KIND_GLOBAL], true);
        $data = $request->validate([
            'title' => ['required', 'string', 'max:160'],
            ...($serverKey ? [] : ['key' => ['required', 'string', 'regex:/^landing:[a-z0-9-]{2,60}$/', Rule::notIn(['landing:home'])]]),
        ], [
            'key.regex' => 'The address is "landing:" followed by 2–60 lower-case letters, digits and dashes.',
            'key.not_in' => 'The address "home" is reserved for the home page.',
        ]);
        $result = $duplicate($document, $serverKey ? null : $data['key'], $data['title'], (bool) $request->user()?->can('storefront.custom_html'));

        return ApiResponse::created([
            'document' => BuilderPresenter::summary($result['document']->load('publishedVersion')),
            'dropped_elements' => $result['dropped_elements'],
        ]);
    }

    /**
     * Show a builder document
     *
     * The summary with the draft as `content`. P1b: product page zones (and their versions for a
     * category or a product) add `preview_product` `{id, slug, name, price, image_url}` — the live
     * product the canvas shows around the zone (the product itself, a product of the category or
     * below it, or the product changed last) — null when there is none; other documents: null.
     */
    public function show(BuilderDocument $document): JsonResponse
    {
        $document->load('publishedVersion');

        return ApiResponse::success(BuilderPresenter::document($document) + ['preview_product' => BuilderPresenter::previewProduct($document)]);
    }

    /**
     * Rename a builder document / switch a popup on or off
     *
     * `{title?, active?}` (at least one). `title` (1–160 characters) renames; audited, the draft
     * and the live page are unchanged. B8b: `active` switches a popup on or off (not versioned):
     * needs storefront.publish (403), popups only (422 NOT_A_POPUP), switching on needs a
     * published version (422 POPUP_NOT_PUBLISHED); audited.
     */
    public function rename(Request $request, BuilderDocument $document, ManageBuilderDocuments $documents): JsonResponse
    {
        $data = $request->validate([
            'title' => ['required_without:active', 'string', 'max:160'],
            'active' => ['sometimes', 'boolean'],
        ]);
        if (array_key_exists('active', $data)) {
            Gate::authorize('storefront.publish');
            $document = $documents->setActive($document, (bool) $data['active']);
        }
        if (array_key_exists('title', $data)) {
            $document = $documents->rename($document, $data['title']);
        }

        return ApiResponse::success(BuilderPresenter::document($document->load('publishedVersion')));
    }

    /**
     * Save the draft
     *
     * The whole document with the revision it was edited from: normalized, sanitized and
     * reference-checked (422 DOCUMENT_INVALID with `details.errors[]` {path, node_id, message});
     * a stale revision is 409 DRAFT_CONFLICT with `details.revision`. Not live until published.
     *
     * B4: elements not allowed in the document's kind are 422 (`code: ELEMENT_NOT_ALLOWED`).
     * Adding a custom HTML element or changing its HTML needs storefront.custom_html: 403
     * CUSTOM_HTML_FORBIDDEN with `details.errors[]` {path, node_id, message, code}.
     */
    public function saveDraft(SaveBuilderDraftRequest $request, BuilderDocument $document, ManageBuilderDocuments $documents, BuilderEditSessions $sessions): JsonResponse
    {
        $saved = $documents->saveDraft(
            $document,
            (int) $request->validated('revision'),
            (array) $request->validated('content'),
            (bool) $request->user()?->can('storefront.custom_html'),
        );
        // B16: counted in the editor's edit session for the activity log (saves are not audited).
        $sessions->recordSave($saved);

        return ApiResponse::success(BuilderPresenter::document($saved->load('publishedVersion')));
    }

    /**
     * Copy a section to other pages
     *
     * B12: `{section: <section or global_section node>, document_ids: uuid[] (1–20, distinct),
     * position: top|bottom}` — appended to the top or the bottom of each document's **draft**
     * (never published), each in its own transaction: new ids for the section and everything in
     * it, no anchor, validated like a draft save in that document's context (allowed elements,
     * global sections that fit, limits, references). Custom HTML in the section needs
     * storefront.custom_html (403 CUSTOM_HTML_FORBIDDEN, nothing copied). Returns `{results:
     * [{document_id, title, status: copied|failed, section_id?, revision?, error?: {code, message,
     * errors?}}]}` in the order of `document_ids`; failed codes: DOCUMENT_NOT_FOUND (also another
     * organization's), TARGET_NOT_SUPPORTED (popups, global sections), DOCUMENT_INVALID. Each copy
     * is audited.
     */
    public function copySection(CopyBuilderSectionRequest $request, CopyBuilderSection $copy): JsonResponse
    {
        $results = $copy(
            $request->section(),
            array_values((array) $request->validated('document_ids')),
            (string) $request->validated('position'),
            (bool) $request->user()?->can('storefront.custom_html'),
        );

        return ApiResponse::success(['results' => $results]);
    }

    /**
     * Check the page
     *
     * B10: what only the server can check before publishing. `{content?}`: unsaved content
     * (normalized like a draft save; malformed is 422 DOCUMENT_INVALID), omitted = the saved
     * draft. Nothing is saved. Returns `{issues: [{code, severity: error|warning|tip, node_id|null,
     * message, details: {path, field, ids?, url?, target?, states?, global_id?, title?}}], counts:
     * {error, warning, tip}, checked_at}` — gone records (the save check's codes),
     * GLOBAL_UNPUBLISHED, ORDER_FORM_PRODUCT_NOT_ON_SALE, LINK_BROKEN (errors); PRODUCT_NOT_LIVE,
     * CATEGORY_HIDDEN, BRAND_HIDDEN, BANNER_NOT_LIVE, MENU_INACTIVE, LINK_UNKNOWN (warnings);
     * FORM_NO_RECIPIENT (tip). Errors don't block publishing.
     */
    public function check(Request $request, BuilderDocument $document, BuilderPageCheck $check): JsonResponse
    {
        $content = $request->validate(['content' => ['sometimes', 'array']])['content'] ?? null;

        return ApiResponse::success($check->check($document, $content));
    }

    /**
     * Publish the draft
     *
     * A new version (number max+1) goes live; audited, the storefront cache is refreshed. B11:
     * `cancel_schedule` (bool, default false) also cancels the pending "publish later" in the same
     * transaction (audited, reason `published_now`).
     */
    public function publish(Request $request, BuilderDocument $document, BuilderPublishSchedules $schedules): JsonResponse
    {
        $data = $request->validate(['note' => ['sometimes', 'nullable', 'string', 'max:160'], 'cancel_schedule' => ['sometimes', 'boolean']]);
        $published = $schedules->publishNow($document, $data['note'] ?? null, (bool) ($data['cancel_schedule'] ?? false));

        return ApiResponse::success(BuilderPresenter::document($published->load('publishedVersion')));
    }

    /**
     * Use the standard page (unpublish a store page design)
     *
     * B14: takes a store page template (`template:<page>`) off the store — the standard page shows
     * again. The draft and the versions stay (publish again to bring it back); a pending "publish
     * later" is cancelled. 422 NOT_A_TEMPLATE for other documents, 409 NOTHING_PUBLISHED when it
     * is not live. Audited (`storefront.builder_unpublished`). Returns the document.
     */
    public function unpublish(BuilderDocument $document, UnpublishStorePage $unpublish): JsonResponse
    {
        return ApiResponse::success(BuilderPresenter::document($unpublish($document)->load('publishedVersion')));
    }

    /**
     * Sample page context
     *
     * B14: what a store page template shows in the editor's canvas: `{context, sample, choices}`
     * for `template` (shop | category | brand | search | blog_post | order | not_found | cart | checkout) and `id`
     * (category / brand / post: id or slug; search: the words; order: id, number or `sample`;
     * omitted = a sensible default). `context` is the page context the storefront builds,
     * `sample` the store API answers the main part draws (`listing` — GET /store/products —,
     * `post` — GET /store/blog/{slug} —, or the masked `order`), `choices` the recent orders to
     * pick from (order only). 404 NOT_FOUND for an unknown id. `lang` picks the language.
     */
    public function sampleContext(Request $request, BuilderSampleContext $samples, BuilderPreviewLocale $locale): JsonResponse
    {
        $data = $request->validate([
            'template' => ['required', Rule::in(ElementRegistry::TEMPLATES)],
            'id' => ['sometimes', 'nullable', 'string', 'max:120'],
        ]);

        return ApiResponse::success($locale->using($request->query('lang'), fn () => $samples->build($data['template'], $data['id'] ?? null)))
            ->header('Cache-Control', 'no-store, private');
    }

    /**
     * Discard the draft
     *
     * Back to the published content (409 NOTHING_PUBLISHED when never published).
     */
    public function discard(BuilderDocument $document, ManageBuilderDocuments $documents): JsonResponse
    {
        return ApiResponse::success(BuilderPresenter::document($documents->discard($document)->load('publishedVersion')));
    }

    /**
     * Version history
     *
     * Newest first: `[{id, kind: version|checkpoint, number|null, name, note, via:
     * manual|scheduled|review|null, published_at|null, created_by, created_at}]`. B11:
     * `include=checkpoints` adds the draft checkpoints (published versions only by default).
     */
    public function versions(Request $request, BuilderDocument $document): JsonResponse
    {
        $include = $request->validate(['include' => ['sometimes', Rule::in(['checkpoints'])]])['include'] ?? null;
        $versions = $document->versions()
            ->when($include === null, fn ($q) => $q->where('kind', BuilderVersion::KIND_VERSION))
            ->orderByDesc('created_at')->orderByRaw('number DESC NULLS LAST')->orderByDesc('id')->get();

        return ApiResponse::success(BuilderPresenter::versions($versions));
    }

    /**
     * Restore a version
     *
     * Copies it into the draft; it goes live when published. Like saving a draft, a version whose
     * custom HTML is not on the page now needs storefront.custom_html: 403 CUSTOM_HTML_FORBIDDEN
     * with `details.errors[]` {path, node_id, message, code}; nothing is restored.
     */
    public function restore(Request $request, BuilderDocument $document, BuilderVersion $version, ManageBuilderDocuments $documents): JsonResponse
    {
        $restored = $documents->restore($document, $version, (bool) $request->user()?->can('storefront.custom_html'));

        return ApiResponse::success(BuilderPresenter::document($restored->load('publishedVersion')));
    }

    /**
     * Delete a builder document
     *
     * With its versions: a landing page, or (B4) a CMS page design, the header, the footer or a
     * zone — the store goes back to the classic rendering. The home page cannot be deleted (422
     * CANNOT_DELETE_HOME). B9: a global section only while unused (409 GLOBAL_IN_USE with
     * `details.used_in` `[{id, title, kind, key}]`).
     */
    public function destroy(BuilderDocument $document, ManageBuilderDocuments $documents): JsonResponse
    {
        $documents->delete($document);

        return ApiResponse::noContent();
    }

    /**
     * Element registry
     *
     * Element types (group, label, translatable props, default props, children; B4: `allowed_in`
     * — the document contexts page | cms | header | footer | zone — and `has_data`), limits and
     * enums for the editor (B4: `enums.icons`, the storefront icon names).
     */
    public function elements(): JsonResponse
    {
        return ApiResponse::success(ElementRegistry::metadata());
    }

    /**
     * Resolve unsaved elements for the canvas
     *
     * `{elements: [{id, type, title, subtitle, config, items, translations}] (≤ 60), media_ids:
     * uuid[] (≤ 200), locale?}`. Each wrapped-section element is validated on its own with the
     * draft-save rules; a valid one is resolved to its draft-render object (with `state`).
     * Returns `{data: {<element id>: …}, media: {<media id>: {url, srcset, width, height,
     * alt}}, errors: {<element or media id>: [{path, message, code?, ids?}]}}` — invalid
     * elements and unknown (or another organization's) media appear only in `errors`. 422
     * only for a malformed envelope.
     *
     * B4: also the data elements `countdown`, `discount`, `promo_card`, `menu`, `faq_list` and
     * `contact_form` as `{id, type, props, translations}`, validated with the draft-save rules
     * (in any context the type is allowed in; organization-owned promotion / product / menu ids)
     * and resolved to their draft-render `data[id]` (an expired countdown or a discount whose
     * promotion is not running keeps its data with `state`; contact_form has no data). A
     * promoted product that is not on sale online is an error (PRODUCT_UNAVAILABLE).
     */
    public function resolve(ResolveBuilderElementsRequest $request, ResolveBuilderElements $resolve): JsonResponse
    {
        // U1: whoever designs application pages only needs their pictures, not the store's records.
        $elements = Gate::allows('storefront.manage') ? $request->elements() : [];

        return ApiResponse::success($resolve($elements, $request->mediaIds(), $request->validated('locale')));
    }

    /**
     * Canvas context
     *
     * `{bootstrap, theme_source, store_url, locales}`: the `/store/bootstrap` payload of the
     * signed-in staff member's organization (also while the store is closed or has no domain;
     * `lang` picks the language) with the **draft theme** (B3, `theme_source: "draft"`), the
     * primary store URL (null without a domain) and the enabled languages. `no-store`.
     */
    public function canvasContext(Request $request, BuilderCanvasContext $context): JsonResponse
    {
        return ApiResponse::success($context->build($request->query('lang')))->header('Cache-Control', 'no-store, private');
    }

    /**
     * Render a document
     *
     * The storefront render payload of the draft (default) or the published version (409
     * NOTHING_PUBLISHED when none), as the store would show it; `lang` picks the language.
     */
    public function render(Request $request, BuilderDocument $document, BuilderPages $pages, BuilderPreviewLocale $locale): JsonResponse
    {
        $source = $request->validate(['source' => ['sometimes', Rule::in(['draft', 'published'])]])['source'] ?? 'draft';

        $payload = $locale->using($request->query('lang'), fn () => $pages->renderDocument($document->load('publishedVersion'), $source), $document);
        if ($payload === null) {
            throw new BusinessRuleViolation('NOTHING_PUBLISHED', 'This page has not been published yet.', [], 409);
        }

        return ApiResponse::success($payload);
    }

    /**
     * Edit a banner of the page
     *
     * The banner update fields (validated like `PATCH /storefront/banners/{banner}`; `placement`
     * is ignored). Copy-on-write: when only this document's draft shows the banner it is
     * updated in place (`replaced: null`); when a homepage section, another document's draft,
     * any published version (this document's own too) or a saved template uses it, a new banner
     * with the submitted values is created (same placement, the name suffixed with the document
     * title) and `replaced: {old_id, new_id}` tells the editor to swap the id in its draft — the
     * live store doesn't change until that draft is published. Popups: 422
     * BANNER_NOT_EDITABLE_HERE. Audited.
     */
    public function editBanner(Request $request, BuilderDocument $document, Banner $banner, EditBuilderBanner $edit): JsonResponse
    {
        $result = $edit->edit($document, $banner, $request->validate(BannerRules::rules(false)));

        return ApiResponse::success([
            'banner' => ContentPresenter::banner($result['banner']),
            'replaced' => $result['replaced'],
        ]);
    }
}
