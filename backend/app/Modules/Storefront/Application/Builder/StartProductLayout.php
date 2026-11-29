<?php

namespace App\Modules\Storefront\Application\Builder;

use App\Modules\OnlineCatalog\Application\Contracts\StorefrontCatalog;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;

/**
 * B22b: "Start from the current layout" — the draft of a product page layout (all products, or
 * the version for a category or a product) that reproduces today's product page:
 *
 * 1. breadcrumbs;
 * 2. two columns — photos | rating, name, price, (the `product.below_price` zone's elements),
 *    buy, wishlist, facts (SKU, category), share;
 * 3. description & reviews; (the `product.after` zone's sections);
 * 4. frequently bought together + related products;
 * 5. recently viewed; (the `product.bottom` zone's sections).
 *
 * The zones are the published versions that product pages of that target show today (resolved
 * like the storefront: product → its categories, nearest first → all products). Copied nodes get
 * fresh ids, no anchors, no A/B test versions, and only the first sticky section stays sticky;
 * the `below_price` zone's elements go into the summary column (global section references there
 * have no column to go into and are left out). Created through ManageBuilderDocuments::create
 * (validated in context `product`, target ownership, the version allowance, 409 when the key
 * exists, audited with `from: current`).
 */
class StartProductLayout
{
    private const BASE_IDS = [
        's_breadcrumbs', 's_product', 's_details', 's_rails', 's_recent',
        'c_breadcrumbs', 'c_gallery', 'c_summary', 'c_details', 'c_rails', 'c_recent',
    ];

    public function __construct(
        private readonly ManageBuilderDocuments $documents,
        private readonly StorefrontCatalog $catalog,
    ) {}

    /**
     * @param  array{type: 'category'|'product', id: string}|null  $target
     */
    public function __invoke(?array $target): BuilderDocument
    {
        $target = $target === null ? null : ['type' => $target['type'], 'id' => strtolower($target['id'])];
        $name = $target === null ? null : ($this->catalog->itemSummaries($target['type'], [$target['id']])[$target['id']]['name'] ?? null);

        return $this->documents->create([
            'kind' => BuilderDocument::KIND_PRODUCT_LAYOUT,
            'key' => BuilderDocument::productLayoutKey($target['type'] ?? null, $target['id'] ?? null),
            'title' => mb_substr('Product page'.($name === null ? '' : ' · '.$name), 0, 160),
            'from' => 'current',
        ], $this->content($target));
    }

    /**
     * @param  array{type: 'category'|'product', id: string}|null  $target
     * @return array<string, mixed>
     */
    public function content(?array $target): array
    {
        $categories = $target === null ? [] : $this->catalog->categoryChain($target['type'], $target['id']);
        $productId = ($target['type'] ?? null) === BuilderDocument::TARGET_PRODUCT ? $target['id'] : null;
        $ids = [];
        $sticky = false;
        $copy = function (string $zone) use ($productId, $categories, &$ids, &$sticky): array {
            $sections = [];
            foreach ($this->zoneSections($zone, $productId, $categories) as $section) {
                $section = CopyBuilderSection::freshIds($section, $ids);
                unset($section['experiment']);
                if (is_array($section['props'] ?? null)) {
                    $section['props']['anchor'] = null;
                    if (($section['props']['sticky'] ?? false) === true && $sticky) {
                        unset($section['props']['sticky']);
                    }
                    $sticky = $sticky || ($section['props']['sticky'] ?? false) === true;
                }
                $sections[] = $section;
            }

            return $sections;
        };
        // The base layout's ids first, so copies never take them.
        foreach ([...self::BASE_IDS, ...array_map(fn (string $type) => self::element($type)['id'], ElementRegistry::PRODUCT)] as $id) {
            $ids[$id] = true;
        }
        $after = $copy('product.after');
        $bottom = $copy('product.bottom');
        $belowPrice = [];
        foreach ($copy('product.below_price') as $section) {
            if (($section['type'] ?? null) === BuilderDocumentSchema::GLOBAL_SECTION) {
                continue;
            }
            foreach ($section['columns'] ?? [] as $column) {
                array_push($belowPrice, ...($column['elements'] ?? []));
            }
        }

        return [
            'schema_version' => BuilderDocumentSchema::SCHEMA_VERSION,
            'sections' => [
                self::section('s_breadcrumbs', [self::column('c_breadcrumbs', 100, [self::element('product_breadcrumbs')])]),
                self::section('s_product', [
                    self::column('c_gallery', 50, [self::element('product_gallery')]),
                    self::column('c_summary', 50, [
                        self::element('product_rating'),
                        self::element('product_title'),
                        self::element('product_price'),
                        ...$belowPrice,
                        self::element('product_buy'),
                        self::element('product_wishlist'),
                        self::element('product_meta'),
                        self::element('product_share'),
                    ]),
                ]),
                self::section('s_details', [self::column('c_details', 100, [self::element('product_details')])]),
                ...$after,
                self::section('s_rails', [self::column('c_rails', 100, [self::element('product_frequently_bought'), self::element('product_related')])]),
                self::section('s_recent', [self::column('c_recent', 100, [self::element('product_recently_viewed')])]),
                ...$bottom,
            ],
        ];
    }

    /**
     * The published sections of the most specific version of a product zone for this target.
     *
     * @param  list<string>  $categories
     * @return list<array<string, mixed>>
     */
    private function zoneSections(string $zone, ?string $productId, array $categories): array
    {
        $keys = BuilderPages::targetedCandidates(fn (?string $type, ?string $id) => BuilderDocument::zoneKey($zone, $type, $id), $productId, $categories);
        $documents = BuilderDocument::query()->where('kind', BuilderDocument::KIND_ZONE)->whereIn('key', $keys)
            ->whereNotNull('published_version_id')->with('publishedVersion')->get()->keyBy('key');
        foreach ($keys as $key) {
            $content = $documents->get($key)?->publishedVersion?->content;
            if ($content !== null) {
                return array_values(array_filter($content['sections'] ?? [], 'is_array'));
            }
        }

        return [];
    }

    /**
     * @param  list<array<string, mixed>>  $columns
     * @return array<string, mixed>
     */
    private static function section(string $id, array $columns): array
    {
        return ['id' => $id, 'type' => 'section', 'props' => ['layout' => 'boxed', 'anchor' => null], 'columns' => $columns];
    }

    /**
     * Full width on phones.
     *
     * @param  list<array<string, mixed>>  $elements
     * @return array<string, mixed>
     */
    private static function column(string $id, int $width, array $elements): array
    {
        return ['id' => $id, 'type' => 'column', 'width' => $width === 100 ? ['base' => 100] : ['base' => $width, 'mobile' => 100], 'elements' => $elements];
    }

    /**
     * @return array<string, mixed>
     */
    private static function element(string $type): array
    {
        return ['id' => 'e_'.substr($type, strlen('product_')), 'type' => $type, 'props' => ElementRegistry::defaults($type)];
    }
}
