<?php

namespace App\Modules\Storefront\Application\Builder\Templates;

use App\Modules\Cms\Application\Contracts\PageDirectory;
use App\Modules\OnlineCatalog\Application\Contracts\StorefrontCatalog;

/**
 * B24b: links of the built-in templates to store addresses this store does not have — a content
 * page (`/pages/about-us`), a category, a brand or a product that is not visible here. Shared by
 * the page wizard (B21: such links are dropped) and the template insert (such links go to the
 * shop instead, `repoint`). Answers are for the current organization (the directories are
 * organization-scoped) and cached for one apply. `tel:`, `#anchor`, `wa.me` and other addresses
 * are never broken here.
 */
class TemplateLinks
{
    /** Where a broken link of an inserted template goes. */
    public const FALLBACK = '/shop';

    private const PATTERN = '#^/(pages|category|brand|product)/([^/?\#]+)/?(?:[?\#].*)?$#i';

    /** @var array<string, bool> "kind/slug" => whether it is on the store */
    private array $known = [];

    /** @var array{category: array<string, true>, brand: array<string, true>}|null */
    private ?array $listings = null;

    public function __construct(
        private readonly PageDirectory $pages,
        private readonly StorefrontCatalog $catalog,
    ) {}

    /**
     * Whether `$url` is a link to a page, category, brand or product the store does not have.
     */
    public function broken(mixed $url): bool
    {
        if (! is_string($url) || preg_match(self::PATTERN, $url, $match) !== 1) {
            return false;
        }
        $kind = strtolower($match[1]);
        $slug = rawurldecode($match[2]);

        return ! ($this->known[$kind.'/'.mb_strtolower($slug)] ??= match ($kind) {
            'pages' => $this->pages->visibleBySlug($slug) !== null,
            'product' => $this->catalog->liveProductId($slug) !== null,
            default => isset($this->listings()[$kind][mb_strtolower($slug)]),
        });
    }

    /**
     * Every broken `url` inside the nodes, set to the shop: `[nodes, re-pointed]` where
     * re-pointed lists each distinct broken address once (`{url, to, count}`, in page order).
     *
     * @param  array<array-key, mixed>  $nodes
     * @return array{0: array<array-key, mixed>, 1: list<array{url: string, to: string, count: int}>}
     */
    public function repoint(array $nodes): array
    {
        $found = [];
        $nodes = $this->walk($nodes, $found);
        $list = [];
        foreach ($found as $url => $count) {
            $list[] = ['url' => (string) $url, 'to' => self::FALLBACK, 'count' => $count];
        }

        return [$nodes, $list];
    }

    /**
     * @param  array<array-key, mixed>  $value
     * @param  array<string, int>  $found
     * @return array<array-key, mixed>
     */
    private function walk(array $value, array &$found): array
    {
        foreach ($value as $key => $item) {
            if ($key === 'url' && $this->broken($item)) {
                $found[$item] = ($found[$item] ?? 0) + 1;
                $value[$key] = self::FALLBACK;
            } elseif (is_array($item)) {
                $value[$key] = $this->walk($item, $found);
            }
        }

        return $value;
    }

    /**
     * Slugs of the visible categories and brands (lower-case).
     *
     * @return array{category: array<string, true>, brand: array<string, true>}
     */
    private function listings(): array
    {
        if ($this->listings === null) {
            $targets = $this->catalog->linkTargets();
            $slugs = fn (array $rows, string $prefix) => array_fill_keys(array_map(
                fn (string $url) => mb_strtolower(rawurldecode(substr($url, strlen($prefix)))),
                array_values(array_filter(array_column($rows, 'url'), fn ($url) => is_string($url) && str_starts_with($url, $prefix))),
            ), true);
            $this->listings = ['category' => $slugs($targets['categories'], '/category/'), 'brand' => $slugs($targets['brands'], '/brand/')];
        }

        return $this->listings;
    }
}
