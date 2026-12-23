<?php

namespace App\Modules\Storefront\Application\Builder;

use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\PlainText;
use App\Modules\Storefront\Application\Queries\ContentSchedule;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\StyleSchema;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;

/**
 * Builder pages as the storefront reads them (B1): the published render payload of the home
 * page or a landing page (cached per content version and language until the next scheduled
 * change, like /store/homepage), the staff draft preview (never cached), whether a builder
 * home page is live (bootstrap) and page titles for the HTML shell.
 *
 * B4: the same for the store header and footer and the shop / product zones (bootstrap
 * `builder.header`, `builder.footer`, `builder.zones`) and for CMS pages designed with the
 * builder (`cms:<page id>`, served with GET /store/pages/{slug}).
 */
class BuilderPages
{
    public function __construct(
        private readonly BuilderPageRenderer $renderer,
        private readonly StorefrontContentVersion $version,
        private readonly TenantContext $tenant,
        private readonly ContentSchedule $schedule,
        private readonly BuilderElementData $elementData,
        private readonly BuilderGlobals $globals,
        private readonly PreviewLinkScope $link,
    ) {}

    /**
     * `home`, or the document key of a landing page slug.
     */
    public static function key(string $slug): string
    {
        return $slug === BuilderDocument::HOME ? BuilderDocument::HOME : BuilderDocument::LANDING_PREFIX.$slug;
    }

    /**
     * The published page, or null when the document does not exist or was never published.
     * B22c / B23a: while a phone preview link is open, the draft (never cached) of every document
     * of the link's organization — every storefront read of a published version comes through here.
     *
     * @return array<string, mixed>|null
     */
    public function published(string $key): ?array
    {
        if ($this->link->active()) {
            return $this->draft($key);
        }

        return $this->version->remember(
            $this->tenant->requireOrganization(),
            'builder:'.$key,
            fn () => $this->render($key, 'published'),
            fn () => $this->nextChange([$key]),
        );
    }

    /**
     * The draft of the page (staff preview), or null when there is no such document.
     *
     * @return array<string, mixed>|null
     */
    public function draft(string $key): ?array
    {
        return $this->render($key, 'draft');
    }

    /**
     * B4: the header, footer and zones for the bootstrap — published, or the drafts (any
     * document that exists, published or not) for a staff draft preview.
     *
     * @return array{header: array<string, mixed>|null, footer: array<string, mixed>|null, zones: array<string, array<string, mixed>|null>}
     */
    public function parts(bool $draft): array
    {
        $draft = $this->drafts($draft);
        $payload = fn (string $key) => $draft ? $this->draft($key) : $this->published($key);
        $zones = [];
        // P1b: the listing zones and the all-products `product.after` (as before); product pages get
        // their zones resolved with the product (productZones()).
        foreach (BuilderDocument::BOOTSTRAP_ZONES as $zone) {
            $zones[$zone] = $payload(BuilderDocument::ZONE_PREFIX.$zone);
        }

        return [
            'header' => $payload(BuilderDocument::HEADER),
            'footer' => $payload(BuilderDocument::FOOTER),
            'zones' => $zones,
        ];
    }

    /**
     * B4: when the published header, footer or zones change on their own (schedules, countdowns,
     * promotions), for the bootstrap cache.
     */
    public function partsNextChange(): ?CarbonImmutable
    {
        return $this->nextChange([BuilderDocument::HEADER, BuilderDocument::FOOTER, ...array_map(fn (string $z) => BuilderDocument::ZONE_PREFIX.$z, BuilderDocument::BOOTSTRAP_ZONES)], false);
    }

    /**
     * P1b: the product page zones of one product, keyed by zone — for each, the most specific
     * version: the product's own (`zone:<zone>@product:<id>`), else the first of its categories
     * that has one (`@category:<id>`, nearest first), else the all-products one (`zone:<zone>`);
     * null when none. Published versions only (each render cached like other builder pages);
     * `$draft` (staff preview): any existing document counts, with its draft.
     *
     * @param  list<string>  $categoryIds  the product's category and its ancestors, nearest first
     * @return array<string, array<string, mixed>|null>
     */
    public function productZones(string $productId, array $categoryIds, bool $draft): array
    {
        $draft = $this->drafts($draft);
        $available = array_flip($draft ? $this->existingZoneKeys() : $this->publishedZoneKeys());
        $result = [];
        foreach (BuilderDocument::PRODUCT_ZONES as $zone) {
            $candidates = [
                BuilderDocument::zoneKey($zone, BuilderDocument::TARGET_PRODUCT, $productId),
                ...array_map(fn (string $id) => BuilderDocument::zoneKey($zone, BuilderDocument::TARGET_CATEGORY, $id), $categoryIds),
                BuilderDocument::zoneKey($zone),
            ];
            $result[$zone] = null;
            foreach ($candidates as $key) {
                if (isset($available[$key])) {
                    $result[$zone] = $draft ? $this->draft($key) : $this->published($key);
                    break;
                }
            }
        }

        return $result;
    }

    /**
     * B22b: the product page layout of one product — the most specific version: the product's
     * own (`product_layout@product:<id>`), else the first of its categories that has one, else
     * the all-products one; null when none. Published only (renders and keys cached per content
     * version like the zones); `$draft` (staff preview): any existing document, with its draft.
     *
     * @param  list<string>  $categoryIds  the product's category and its ancestors, nearest first
     * @return array<string, mixed>|null
     */
    public function productLayout(string $productId, array $categoryIds, bool $draft): ?array
    {
        $draft = $this->drafts($draft);
        $query = fn () => BuilderDocument::query()->where('kind', BuilderDocument::KIND_PRODUCT_LAYOUT);
        $available = array_flip($draft ? $query()->pluck('key')->all() : $this->version->remember(
            $this->tenant->requireOrganization(),
            'builder:product-layout-keys',
            fn () => $query()->whereNotNull('published_version_id')->pluck('key')->all(),
        ));
        foreach (self::targetedCandidates(fn (?string $type, ?string $id) => BuilderDocument::productLayoutKey($type, $id), $productId, $categoryIds) as $key) {
            if (isset($available[$key])) {
                return $draft ? $this->draft($key) : $this->published($key);
            }
        }

        return null;
    }

    /**
     * P1b / B22b: the keys a product page looks for, most specific first — the product's own
     * version, its categories' (nearest first), then the all-products one.
     *
     * @param  callable(?string, ?string): string  $key  (target type, target id) → document key
     * @param  list<string>  $categoryIds
     * @return list<string>
     */
    public static function targetedCandidates(callable $key, ?string $productId, array $categoryIds): array
    {
        return [
            ...($productId === null ? [] : [$key(BuilderDocument::TARGET_PRODUCT, $productId)]),
            ...array_map(fn (string $id) => $key(BuilderDocument::TARGET_CATEGORY, $id), $categoryIds),
            $key(null, null),
        ];
    }

    /**
     * P1b: keys of the organization's published product zone documents (all products and
     * versions), cached per content version (publishing or deleting bumps it).
     *
     * @return list<string>
     */
    private function publishedZoneKeys(): array
    {
        return $this->version->remember(
            $this->tenant->requireOrganization(),
            'builder:product-zone-keys',
            fn () => $this->productZoneKeys()->whereNotNull('published_version_id')->pluck('key')->all(),
        );
    }

    /**
     * @return list<string>
     */
    private function existingZoneKeys(): array
    {
        return $this->productZoneKeys()->pluck('key')->all();
    }

    /**
     * @return Builder<BuilderDocument>
     */
    private function productZoneKeys(): Builder
    {
        return BuilderDocument::query()->where('kind', BuilderDocument::KIND_ZONE)
            ->where(function (Builder $q) {
                foreach (BuilderDocument::PRODUCT_ZONES as $zone) {
                    $q->orWhere('key', BuilderDocument::zoneKey($zone))->orWhere('key', 'like', BuilderDocument::zoneKey($zone).'@%');
                }
            });
    }

    /**
     * B4: the design of a CMS page — published (cached), or the draft for a staff preview.
     *
     * @return array<string, mixed>|null
     */
    public function cmsPage(string $pageId, bool $draft): ?array
    {
        $key = BuilderDocument::CMS_PREFIX.strtolower($pageId);

        return $this->drafts($draft) ? $this->draft($key) : $this->published($key);
    }

    /**
     * @param  'published'|'draft'  $source
     * @return array<string, mixed>|null
     */
    public function render(string $key, string $source): ?array
    {
        $document = BuilderDocument::query()->builder()->with('publishedVersion')->where('key', $key)->first();
        if ($document === null) {
            return null;
        }

        return $this->renderDocument($document, $source);
    }

    /**
     * @param  'published'|'draft'  $source
     * @return array<string, mixed>|null null when the published source is asked for and none exists
     */
    public function renderDocument(BuilderDocument $document, string $source): ?array
    {
        if ($source === 'draft') {
            return $this->renderer->render($document, $document->draft, null, 'draft');
        }
        $version = $document->publishedVersion;

        return $version === null ? null : $this->renderer->render($document, $version->content, $version->number, 'published');
    }

    /**
     * B14: which store page templates the storefront uses (bootstrap `builder.templates`), every
     * template key → published (`$draft`, staff preview and canvas: a design exists).
     *
     * @return array<string, bool>
     */
    public function templates(bool $draft): array
    {
        $draft = $this->drafts($draft);
        $keys = BuilderDocument::query()->where('kind', BuilderDocument::KIND_PAGE)
            ->where('key', 'like', BuilderDocument::TEMPLATE_PREFIX.'%')
            ->when(! $draft, fn (Builder $q) => $q->whereNotNull('published_version_id'))
            ->pluck('key')->all();

        $result = [];
        foreach (ElementRegistry::TEMPLATES as $template) {
            $result[$template] = in_array(BuilderDocument::TEMPLATE_PREFIX.$template, $keys, true);
        }

        return $result;
    }

    public function hasPublishedHome(): bool
    {
        // B22c / B23a: while a phone preview link is open, the home page's draft shows, published or not.
        return BuilderDocument::query()->where('key', BuilderDocument::HOME)
            ->when(! $this->link->active(), fn (Builder $q) => $q->whereNotNull('published_version_id'))->exists();
    }

    /**
     * Title of a landing page the shell may serve: published, or any existing one for a
     * staff draft preview.
     */
    public function landingTitle(string $slug, bool $draft): ?string
    {
        $query = BuilderDocument::query()->where('key', BuilderDocument::LANDING_PREFIX.$slug);
        // B22c / B23a: while a phone preview link is open, any existing page is served.
        if (! $this->drafts($draft)) {
            $query->whereNotNull('published_version_id');
        }

        return $query->value('title');
    }

    /**
     * P2b: share card data of a landing page the shell may serve (published, or any existing one
     * for a staff draft preview): its title, the first text element as a plain-text excerpt
     * (≤ 160 characters, null without one) and the first image of the page (image elements,
     * galleries, section backgrounds… in document order) with its alt text — from the same render
     * payload shoppers get (the published one is cached).
     *
     * @return array{title: string, description: ?string, image_url: ?string, image_alt: ?string}|null
     */
    public function landingMeta(string $slug, bool $draft): ?array
    {
        $title = $this->landingTitle($slug, $draft);
        if ($title === null) {
            return null;
        }
        $key = self::key($slug);
        $payload = $this->drafts($draft) ? $this->draft($key) : $this->published($key);
        $media = (array) ($payload['media'] ?? []);
        $description = null;
        $image = null;
        BuilderDocumentSchema::walk(['sections' => $payload['sections'] ?? []], function (array $node) use ($media, &$description, &$image) {
            $type = $node['type'] ?? null;
            $ids = [...StyleSchema::mediaIds(is_array($node['style'] ?? null) ? $node['style'] : [])];
            if (is_string($type) && $type !== 'section' && $type !== 'column') {
                array_push($ids, ...ElementRegistry::mediaIds($type, is_array($node['props'] ?? null) ? $node['props'] : []));
            }
            foreach ($ids as $id) {
                $ref = $media[$id] ?? null;
                if ($image === null && is_array($ref) && is_string($ref['url'] ?? null)) {
                    $image = $ref;
                    // An image element's own alt text wins over the library's.
                    $own = $type === 'image' ? ($node['props']['alt'] ?? null) : null;
                    if (is_string($own) && trim($own) !== '') {
                        $image['alt'] = trim($own);
                    }
                }
            }
            if ($description === null && $type === 'text' && is_string($node['props']['html'] ?? null)) {
                $description = PlainText::excerpt($node['props']['html'], 160);
            }
        });

        return [
            'title' => $title,
            'description' => $description,
            'image_url' => $image['url'] ?? null,
            'image_alt' => is_string($image['alt'] ?? null) && $image['alt'] !== '' ? $image['alt'] : ($image === null ? null : $title),
        ];
    }

    /**
     * B9: the search & sharing settings of a page the shell serves — the home page (`home`), a
     * landing page (`landing:<slug>`) or a CMS page design (`cms:<page id>`) — from the same render
     * payload shoppers get (`document.seo`, in the current language): published (cached), or the
     * draft for a staff preview; null without a document, a published version or settings.
     *
     * @return array{title: ?string, description: ?string, image: ?array<string, mixed>, noindex: bool, nofollow?: bool, canonical?: ?string}|null
     */
    public function seo(string $key, bool $draft): ?array
    {
        $payload = $this->drafts($draft) ? $this->draft($key) : $this->published($key);
        $seo = $payload['document']['seo'] ?? null;

        return is_array($seo) ? $seo : null;
    }

    /**
     * B23a: a staff draft preview (`$draft`) or an open phone preview link — the link follows the
     * shopper to every page of its organization's store, each shown as its draft (any existing
     * document counts, published or not). The tenant scope keeps it to that organization.
     */
    private function drafts(bool $draft): bool
    {
        return $draft || $this->link->active();
    }

    /**
     * The next instant the published content of these documents changes on its own.
     *
     * @param  list<string>  $keys
     * @param  bool  $withSchedule  include the store's content schedule (banners, catalog, …)
     */
    private function nextChange(array $keys, bool $withSchedule = true): ?CarbonImmutable
    {
        $times = $withSchedule ? [$this->schedule->nextChange()] : [];
        $documents = BuilderDocument::query()->builder()->with('publishedVersion')->whereIn('key', $keys)->whereNotNull('published_version_id')->get();
        foreach ($documents as $document) {
            $content = $document->publishedVersion?->content;
            if ($content !== null) {
                // B9: the references' own schedules, and what the global sections show.
                $expanded = $this->globals->expand($content, 'published', $document->contentContext());
                $times[] = BuilderPageRenderer::nextScheduleChange($content);
                $times[] = BuilderPageRenderer::nextScheduleChange($expanded);
                $times[] = $this->elementData->nextChange($expanded);
            }
        }
        $times = array_filter($times);
        usort($times, fn (CarbonImmutable $a, CarbonImmutable $b) => $a <=> $b);

        return $times[0] ?? null;
    }
}
