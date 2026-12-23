<?php

namespace App\Modules\Storefront\Presentation\Http\Controllers;

use App\Modules\Cms\Application\Contracts\BlogDirectory;
use App\Modules\Cms\Application\Contracts\PageDirectory;
use App\Modules\OnlineCatalog\Application\Contracts\StorefrontCatalog;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Localization\FixedText;
use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Storefront\Application\Builder\BuilderPages;
use App\Modules\Storefront\Application\Builder\ManageThemeDraft;
use App\Modules\Storefront\Application\Contracts\StoreTracking;
use App\Modules\Storefront\Application\Queries\StorefrontBootstrap;
use App\Modules\Storefront\Application\Redirects\StorefrontRedirects;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Presentation\Http\Middleware\ResolveStorefront;
use App\Modules\Storefront\Presentation\Http\Support\StaffPreview;
use App\Modules\Storefront\Presentation\Http\Support\StructuredData;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;

/**
 * Serves the built storefront page (frontend/dist/storefront.html) for every storefront
 * URL, with the page's metadata written into the HTML on the server (ADR-008) and the
 * bootstrap payload inlined so the first paint needs no extra request.
 *
 * Paths the storefront does not have yet are answered with status 404 while the SPA
 * renders its not-found page, so crawlers never index dead URLs.
 *
 * E12: schema.org JSON-LD per page type (Organization everywhere; WebSite on the homepage;
 * Product + BreadcrumbList on products; CollectionPage + BreadcrumbList on categories and
 * brands; BlogPosting + BreadcrumbList on posts; BreadcrumbList on content pages and blog
 * categories) — only Organization on noindex pages. Listings canonicalize to the unfiltered
 * URL (`?page=N` kept beyond page 1) and are noindex,follow when filtered or sorted. With
 * `allow_indexing` off every page is noindex.
 *
 * E12b: the page's language (LocaleContext: `?lang=` > `lang` cookie > store default) sets
 * `<html lang>`, the localized title / description / Open Graph texts, `og:locale` (+ the
 * other language as `og:locale:alternate`) and JSON-LD `inLanguage`. The canonical URL is
 * the page in its language: `lang` is kept only when it is not the store default. Indexable
 * pages of a store with Bangla on list both languages and `x-default` (the default
 * language's URL) as `<link rel="alternate" hreflang>`.
 *
 * B3: `?preview=draft` from staff of the store (storefront.view) inlines the bootstrap with the
 * draft theme (`theme_source: "draft"`); such pages are `no-store` and noindex.
 *
 * P2b: share cards — `twitter:card` (`summary_large_image` with an image, else `summary`),
 * `twitter:title|description|image(:alt)` on every page, `og:image:alt` with the image (product
 * name, post title, the landing image's alt text); campaign pages (`/p/<slug>`) get the first
 * image of the page and its first text as `og:image` / `og:description`.
 *
 * B9: builder pages' own search & sharing settings (`seo` of the published home page, campaign
 * page or content page design; the draft in a staff preview): the title as written (no store
 * suffix), the description and the share image replace the fallbacks; `noindex` makes the page
 * noindex. Products and the blog are unchanged.
 *
 * PB5: `nofollow` adds nofollow to the robots meta and X-Robots-Tag; `canonical` (a URL, or a
 * path on the store made absolute) replaces the page's canonical and og:url — without hreflang
 * alternates, since the page names another address as the one to index.
 *
 * B16: a path that would be a 404 and has a storefront redirect answers with that 301 / 302
 * (the request's query string kept), counted at most once a minute; live pages always win.
 *
 * BD1c: the store's pasted tracking code (Marketing → Tracking & pixels) goes raw at the end of
 * `<head>` and right before `</body>` — on public pages only (never a staff preview or any
 * `?preview` address, where the bootstrap's `tracking` is null too).
 */
class StorefrontShellController
{
    /** Storefront routes that exist in this phase (exact paths); content pages are looked up. */
    private const KNOWN_PATHS = ['/', '/shop', '/search', '/blog', '/newsletter/confirm', '/newsletter/unsubscribe', '/track-order', ...self::ACCOUNT_PATHS];

    /** Shopper pages (E7, E8a, E9, E10b returns): account, cart, wishlist and checkout. Personal, never indexed. */
    private const ACCOUNT_PATHS = [
        '/account', '/account/login', '/account/register', '/account/forgot-password', '/account/reset-password',
        '/account/verify-email', '/account/profile', '/account/addresses', '/account/orders', '/account/reviews', '/account/returns',
        '/cart', '/wishlist', '/checkout',
    ];

    /** Utility pages that search engines should not index (BD1a: "track my order"). */
    private const NOINDEX_PATHS = ['/search', '/newsletter/confirm', '/newsletter/unsubscribe', '/track-order', ...self::ACCOUNT_PATHS];

    /** Query parameters that neither filter a listing nor change its canonical URL (campaign tracking). */
    private const TRACKING_PARAMETERS = ['gclid', 'fbclid', 'msclkid', 'ref'];

    public const ROBOTS_NOINDEX = 'noindex, follow';

    public function __invoke(Request $request, StorefrontBootstrap $bootstrap, PageDirectory $pages, StorefrontCatalog $catalog, BlogDirectory $blog, LocaleContext $locale, BuilderPages $builder, ManageThemeDraft $themeDraft, StorefrontRedirects $redirects, StoreTracking $tracking): SymfonyResponse
    {
        $shell = config('storefront.shell_path');
        if (! is_string($shell) || ! is_file($shell)) {
            return response('The storefront has not been built. Run "npm run build" in frontend/.', 503, ['Content-Type' => 'text/plain; charset=UTF-8']);
        }

        // B1 / B3: staff draft preview (`?preview=draft`) — builder pages and the theme as drafted.
        $draftPreview = StaffPreview::draft($request);
        $data = ($draftPreview ? $bootstrap->buildWithTheme($themeDraft->settings()) + ['theme_source' => 'draft'] : $bootstrap->build())
            + ['preview' => $request->attributes->get(ResolveStorefront::ATTRIBUTE)['preview']];
        // BD1c: pixels and pasted tracking code only on public pages — never in a staff preview
        // (closed store, `?preview=draft`, blog `?preview`) or any `?preview` address.
        // B22c: a phone preview link (`?preview_token=`, valid or not) is never a public page either.
        $linkPreview = $request->query->has('preview_token');
        $publicPage = ! $data['preview'] && ! $draftPreview && ! $linkPreview && ! $request->query->has('preview');
        if (! $publicPage) {
            $data['tracking'] = null;
        }
        $trackingCode = $publicPage ? $tracking->current() : null;
        $store = $data['store']['name'];
        $path = '/'.ltrim($request->path(), '/');
        $meta = ['title' => $store, 'description' => $data['store']['description']];
        $status = in_array($path, self::KNOWN_PATHS, true) ? 200 : 404;
        $lang = $locale->current();
        $t = fn (string $text) => FixedText::get($text, $lang);
        $ld = new StructuredData($request->getSchemeAndHttpHost(), $lang);
        /** @var list<array<string, mixed>> $documents structured data besides Organization */
        $documents = [];
        $isListing = in_array($path, ['/shop', '/blog'], true);

        /** B9: the builder page's own search & sharing settings (home, campaign and designed content pages). */
        $pageSeo = null;
        if ($path === '/') {
            $documents[] = $ld->website($store);
            $pageSeo = $builder->seo(BuilderDocument::HOME, $draftPreview);
        }
        if (preg_match('#^/pages/([a-z0-9-]{1,100})$#', $path, $m) === 1 && ($page = $pages->visibleBySlug($m[1])) !== null) {
            $status = 200;
            $meta = [
                'title' => ($page['seo_title'] ?? $page['title']).' | '.$store,
                'description' => $page['seo_description'] ?? $data['store']['description'],
            ];
            $documents[] = $ld->breadcrumbs([['name' => $t('Home'), 'url' => '/'], ['name' => $page['title'], 'url' => '/pages/'.$page['slug']]]);
            $pageSeo = $builder->seo(BuilderDocument::CMS_PREFIX.strtolower($page['id']), $draftPreview);
        }
        // B1: store builder landing pages (/p/{slug}); staff may preview a draft (?preview=draft).
        $builderPreview = false;
        if (preg_match('#^/p/([a-z0-9-]{2,60})$#', $path, $m) === 1) {
            $builderPreview = $draftPreview;
            // P2b: share cards — the page's first image and first text.
            $landing = $builder->landingMeta($m[1], $builderPreview);
            if ($landing !== null) {
                $status = 200;
                $meta = [
                    'title' => $landing['title'].' | '.$store,
                    'description' => $landing['description'] ?? $data['store']['description'],
                    'image' => $ld->absolute($landing['image_url']),
                    'image_alt' => $landing['image_alt'],
                ];
                $pageSeo = $builder->seo(BuilderPages::key($m[1]), $builderPreview);
            }
        }
        // B9: what the merchant wrote wins (title as written, no store suffix); the rest falls back.
        $seoNoindex = false;
        $seoNofollow = false;
        $seoCanonical = null;
        if ($pageSeo !== null) {
            if (is_string($pageSeo['title']) && trim($pageSeo['title']) !== '') {
                $meta['title'] = $pageSeo['title'];
            }
            if (is_string($pageSeo['description']) && trim($pageSeo['description']) !== '') {
                $meta['description'] = $pageSeo['description'];
            }
            if (is_string($pageSeo['image']['url'] ?? null)) {
                $meta['image'] = $ld->absolute($pageSeo['image']['url']);
                $alt = $pageSeo['image']['alt'] ?? null;
                $meta['image_alt'] = is_string($alt) && trim($alt) !== '' ? $alt : $meta['title'];
            }
            $seoNoindex = $pageSeo['noindex'] === true;
            $seoNofollow = ($pageSeo['nofollow'] ?? false) === true;
            $seoCanonical = is_string($pageSeo['canonical'] ?? null) && BuilderDocumentSchema::canonicalAddress($pageSeo['canonical']) ? $pageSeo['canonical'] : null;
        }
        // The blog (E11): index, category pages and posts (staff may preview unpublished posts).
        if ($path === '/blog') {
            $meta['title'] = $t('Blog').' | '.$store;
        }
        $blogPreview = false;
        if (preg_match('#^/blog/category/([A-Za-z0-9-]{1,100})$#', $path, $m) === 1 && ($category = $blog->categoryMeta($m[1])) !== null) {
            $status = 200;
            $isListing = true;
            $meta = [
                'title' => $category['name'].' | '.$store,
                'description' => $category['description'] ?? $data['store']['description'],
            ];
            $documents[] = $ld->breadcrumbs([
                ['name' => $t('Home'), 'url' => '/'],
                ['name' => $t('Blog'), 'url' => '/blog'],
                ['name' => $category['name'], 'url' => '/blog/category/'.$category['slug']],
            ]);
        } elseif (preg_match('#^/blog/([A-Za-z0-9-]{1,100})$#', $path, $m) === 1) {
            $blogPreview = $request->boolean('preview') && $this->canManageContent($request);
            $post = $blog->postMeta($m[1], $blogPreview);
            if ($post !== null) {
                $status = 200;
                $meta = [
                    'title' => ($post['seo_title'] ?? $post['title']).' | '.$store,
                    'description' => $post['description'] ?? $data['store']['description'],
                    'image' => $ld->absolute($post['image_url']),
                    'image_alt' => $post['title'],
                    'type' => 'article',
                ];
                $postUrl = $request->getSchemeAndHttpHost().'/blog/'.$post['slug'];
                $documents[] = $ld->blogPosting($post, $postUrl, $this->organization($ld, $data));
                $documents[] = $ld->breadcrumbs([
                    ['name' => $t('Home'), 'url' => '/'],
                    ['name' => $t('Blog'), 'url' => '/blog'],
                    ...($post['category'] === null ? [] : [['name' => $post['category']['name'], 'url' => '/blog/category/'.$post['category']['slug']]]),
                    ['name' => $post['title'], 'url' => '/blog/'.$post['slug']],
                ]);
            }
        }
        if ($path === '/shop') {
            $meta['title'] = $t('Shop').' | '.$store;
        }
        if ($path === '/search') {
            $meta['title'] = $t('Search').' | '.$store;
        }
        if ($path === '/track-order') {
            $meta['title'] = $t('Track your order').' | '.$store;
        }
        if (in_array($path, self::ACCOUNT_PATHS, true)) {
            $meta['title'] = $t(match ($path) {
                '/cart' => 'Cart',
                '/wishlist' => 'Wishlist',
                '/checkout' => 'Checkout',
                default => 'My account',
            }).' | '.$store;
        }
        // Order confirmation / status pages (E8a): personal, never indexed; the SPA asks the API.
        // and the customer's own order page in the account area (E9).
        $orderPage = preg_match('#^/(order|account/orders)/[A-Za-z0-9-]{1,40}$#', $path) === 1;
        if ($orderPage) {
            $status = 200;
            $meta['title'] = $t('Your order').' | '.$store;
        }
        // POS1d: a till sale's digital receipt (personal, never indexed; the SPA asks the API).
        if (preg_match('#^/receipt/[A-Za-z0-9]{32,48}$#', $path) === 1) {
            $orderPage = true;
            $status = 200;
            $meta['title'] = $t('Your receipt').' | '.$store;
        }
        if (preg_match('#^/(category|brand|product)/([A-Za-z0-9-]{1,120})$#', $path, $m) === 1 && ($found = $catalog->pageMeta($m[1], $m[2])) !== null) {
            $status = 200;
            $meta = [
                'title' => $found['title'].' | '.$store,
                'description' => $found['description'] ?? $data['store']['description'],
                'image' => $ld->absolute($found['image_url']),
                // P2b: what the share card's image shows.
                'image_alt' => $found['name'],
                'type' => $m[1] === 'product' ? 'product' : 'website',
            ];
            if ($m[1] === 'product' && isset($found['product'])) {
                $documents[] = $ld->product($found['product'], (string) ($data['store']['currency'] ?? config('pos.default_currency', 'BDT')));
            } elseif ($m[1] !== 'product') {
                $isListing = true;
                $documents[] = $ld->collectionPage($found['name'], $found['description'], $path);
            }
            if ($found['breadcrumbs'] !== []) {
                $documents[] = $ld->breadcrumbs($found['breadcrumbs']);
            }
        }

        // B16: an old address that is no live page answers with its redirect (before the SPA renders).
        if ($status === 404 && ($redirect = $redirects->find($path)) !== null) {
            $redirects->hit($redirect);

            return redirect(StorefrontRedirects::location($redirect, $request->getQueryString()), $redirect->type);
        }

        // Listings: the canonical URL drops filters, sort and tracking but keeps ?page=N (N > 1);
        // a filtered or sorted listing is noindex,follow so only the plain listing is indexed.
        $canonical = $request->url();
        $filtered = false;
        if ($isListing && $status === 200) {
            // E12b: `lang` picks the language, it does not filter (the canonical keeps it below).
            $query = array_diff_key($request->query(), array_flip(['page', 'lang', ...self::TRACKING_PARAMETERS]));
            $query = array_filter($query, fn ($v, $k) => ! str_starts_with((string) $k, 'utm_'), ARRAY_FILTER_USE_BOTH);
            $filtered = $query !== [];
            $page = filter_var($request->query('page'), FILTER_VALIDATE_INT);
            if (is_int($page) && $page > 1) {
                $canonical .= '?page='.$page;
            }
        }

        $noindex = $data['preview'] || $blogPreview || $draftPreview || $linkPreview || $status === 404 || $orderPage || $filtered || $seoNoindex
            || in_array($path, self::NOINDEX_PATHS, true)
            || ! ($data['store']['allow_indexing'] ?? true);

        // Structured data never describes pages search engines should not index (except who runs the store).
        $documents = [$this->organization($ld, $data), ...($noindex ? [] : $documents)];

        // E12b: the canonical URL is the page in its language (`lang` only when not the
        // default); indexable pages list every language and x-default.
        $alternates = [];
        if ($seoCanonical !== null && $status === 200) {
            // PB5: the page's own preferred address, as the owner wrote it.
            $canonical = str_starts_with($seoCanonical, '/') ? ($ld->absolute($seoCanonical) ?? $seoCanonical) : $seoCanonical;
        } else {
            if ($locale->banglaEnabled() && ! $noindex) {
                foreach ($locale->enabled() as $code) {
                    $alternates[$code] = $this->inLanguage($canonical, $code, $locale->defaultLocale());
                }
                $alternates['x-default'] = $canonical;
            }
            $canonical = $this->inLanguage($canonical, $lang, $locale->defaultLocale());
        }
        $robots = self::robots($noindex, $seoNofollow && $status === 200);
        $languages = ['current' => $lang, 'others' => array_values(array_diff($locale->enabled(), [$lang])), 'alternates' => $alternates];

        $html = $this->inject((string) file_get_contents($shell), $data, $meta, $canonical, $robots, $documents, $languages, $trackingCode);

        return response($html, $status, ['Content-Type' => 'text/html; charset=UTF-8', 'Vary' => 'Cookie'])
            // Previews of a closed store must never be cached or indexed.
            ->header('Cache-Control', $data['preview'] || $blogPreview || $draftPreview ? 'no-store' : 'no-cache')
            ->header('X-Robots-Tag', $noindex ? 'noindex'.($seoNofollow && $status === 200 ? ', nofollow' : '') : ($seoNofollow && $status === 200 ? 'nofollow' : 'all'));
    }

    /** The robots meta content: null when the page may be indexed and its links followed. */
    private static function robots(bool $noindex, bool $nofollow): ?string
    {
        return match (true) {
            $noindex && $nofollow => 'noindex, nofollow',
            $noindex => self::ROBOTS_NOINDEX,
            $nofollow => 'nofollow',
            default => null,
        };
    }

    /**
     * The URL of the page in `$code`: the default language's URL has no `lang`.
     */
    private function inLanguage(string $url, string $code, string $default): string
    {
        return $code === $default ? $url : $url.(str_contains($url, '?') ? '&' : '?').'lang='.$code;
    }

    /**
     * @param  array<string, mixed>  $data  bootstrap payload
     * @return array<string, mixed>
     */
    private function organization(StructuredData $ld, array $data): array
    {
        return $ld->organization($data['store']['name'], $data['theme']['logo']['url'] ?? null, $data['theme']['footer']['contact'] ?? []);
    }

    /**
     * A signed-in staff member of this store who may manage content (blog previews).
     */
    private function canManageContent(Request $request): bool
    {
        $user = $request->user();

        return $user instanceof TenantUser
            && $user->isActive()
            && $user->organizationId() === $request->attributes->get(ResolveStorefront::ATTRIBUTE)['organization_id']
            && $user->can('cms.manage');
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array{title: string, description: ?string, image?: ?string, image_alt?: ?string, type?: string}  $meta
     * @param  list<array<string, mixed>>  $documents  JSON-LD
     * @param  array{current: string, others: list<string>, alternates: array<string, string>}  $languages
     * @param  array{head_code?: ?string, body_code?: ?string}|null  $code  BD1c: pasted tracking code (public pages only)
     */
    private function inject(string $html, array $data, array $meta, string $url, ?string $robots, array $documents, array $languages, ?array $code = null): string
    {
        $e = fn (?string $v) => htmlspecialchars((string) $v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $name = $data['store']['name'];
        $title = $meta['title'];
        $description = $meta['description'];

        $head = [
            '<meta name="description" content="'.$e($description).'">',
            '<meta name="theme-color" content="'.$e($data['theme']['colors']['accent']).'">',
            '<link rel="canonical" href="'.$e($url).'">',
            '<meta property="og:type" content="'.$e($meta['type'] ?? 'website').'">',
            '<meta property="og:site_name" content="'.$e($name).'">',
            '<meta property="og:title" content="'.$e($title).'">',
            '<meta property="og:url" content="'.$e($url).'">',
            '<meta property="og:locale" content="'.LocaleContext::ogLocale($languages['current']).'">',
        ];
        foreach ($languages['others'] as $other) {
            $head[] = '<meta property="og:locale:alternate" content="'.LocaleContext::ogLocale($other).'">';
        }
        foreach ($languages['alternates'] as $hreflang => $href) {
            $head[] = '<link rel="alternate" hreflang="'.$e($hreflang).'" href="'.$e($href).'">';
        }
        if ($description) {
            $head[] = '<meta property="og:description" content="'.$e($description).'">';
        }
        if (! empty($meta['image'])) {
            $head[] = '<meta property="og:image" content="'.$e($meta['image']).'">';
            if (! empty($meta['image_alt'])) {
                $head[] = '<meta property="og:image:alt" content="'.$e($meta['image_alt']).'">';
            }
        }
        // P2b: X (Twitter) cards — a large image card when the page has an image.
        $head[] = '<meta name="twitter:card" content="'.(empty($meta['image']) ? 'summary' : 'summary_large_image').'">';
        $head[] = '<meta name="twitter:title" content="'.$e($title).'">';
        if ($description) {
            $head[] = '<meta name="twitter:description" content="'.$e($description).'">';
        }
        if (! empty($meta['image'])) {
            $head[] = '<meta name="twitter:image" content="'.$e($meta['image']).'">';
            if (! empty($meta['image_alt'])) {
                $head[] = '<meta name="twitter:image:alt" content="'.$e($meta['image_alt']).'">';
            }
        }
        if ($data['theme']['favicon']) {
            $head[] = '<link rel="icon" href="'.$e($data['theme']['favicon']['url']).'">';
        }
        // B10: a custom body font is preloaded (built-in fonts are preloaded by the storefront build).
        foreach ($data['theme']['fonts']['custom'] ?? [] as $font) {
            if (($font['id'] ?? null) === ($data['theme']['fonts']['body'] ?? null)) {
                $head[] = '<link rel="preload" as="font" type="font/woff2" href="'.$e($font['url']).'" crossorigin>';
            }
        }
        if ($robots !== null) {
            $head[] = '<meta name="robots" content="'.$e($robots).'">';
        }
        if ($documents !== []) {
            $head[] = StructuredData::scripts($documents);
        }
        // JSON_HEX_* keeps "</script>" and friends from ending the element early.
        $json = json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $head[] = '<script id="storefront-bootstrap" type="application/json">'.$json.'</script>';

        $html = preg_replace('#<title>.*?</title>#s', '<title>'.$e($title).'</title>', $html, 1) ?? $html;
        // E12b: <html lang> is the page's language (replaced, or added when the build has none).
        $html = preg_match('#<html[^>]*\slang="#', $html) === 1
            ? (preg_replace('#<html([^>]*?)\slang="[^"]*"#', '<html$1 lang="'.$e($languages['current']).'"', $html, 1) ?? $html)
            : (preg_replace('#<html(?=[\s>])#', '<html lang="'.$e($languages['current']).'"', $html, 1) ?? $html);
        // D1: the store's dark mode on <html> before the app runs, so a dark device paints the
        // page dark from the first frame (storefront.css); off adds nothing.
        $dark = $data['theme']['dark_mode'] ?? 'off';
        if (in_array($dark, ['auto', 'toggle'], true)) {
            // DT: after the existing attributes, so `<html lang="…"` stays first.
            $html = preg_replace('#<html((?:\s[^>]*)?)>#', '<html$1 data-sf-dark="'.$dark.'">', $html, 1) ?? $html;
        }
        if ($data['theme']['favicon']) {
            $html = preg_replace('#<link rel="icon"[^>]*>#', '', $html, 1) ?? $html;
        }

        // BD1c: the store's pasted tracking code, raw by design (only holders of
        // storefront.custom_html can save it): at the end of <head> and right before </body>.
        $headCode = is_string($code['head_code'] ?? null) && $code['head_code'] !== '' ? "\n    ".$code['head_code'] : '';
        $html = str_replace('</head>', implode("\n    ", $head).$headCode."\n  </head>", $html);
        $bodyCode = $code['body_code'] ?? null;
        if (is_string($bodyCode) && $bodyCode !== '' && ($at = strrpos($html, '</body>')) !== false) {
            $html = substr($html, 0, $at).$bodyCode."\n  ".substr($html, $at);
        }

        return $html;
    }
}
