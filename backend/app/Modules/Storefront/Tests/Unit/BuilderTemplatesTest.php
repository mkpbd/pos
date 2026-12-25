<?php

namespace App\Modules\Storefront\Tests\Unit;

use App\Modules\Storefront\Application\Builder\Templates\BuilderTemplateLibrary;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use App\Modules\Storefront\Domain\Builder\Templates\PortableTemplate;
use App\Modules\Storefront\Domain\Builder\Templates\TemplateReferenceResolver;
use App\Modules\Storefront\Domain\ThemePresets;
use Illuminate\Support\Facades\Validator;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * B5: every built-in template (resources/builder-templates) — the manifest is complete, each
 * template converts with a fake resolver into content that BuilderDocumentSchema accepts in
 * every context it is offered in (with and without the store's menus), every photo exists, node
 * ids are unique, banners are valid and no template names another organization's records.
 */
class BuilderTemplatesTest extends TestCase
{
    private static function directory(): string
    {
        return dirname(__DIR__, 5).'/resources/builder-templates';
    }

    /**
     * @return list<array<string, mixed>>
     */
    private static function manifest(): array
    {
        return json_decode((string) file_get_contents(self::directory().'/manifest.json'), true, flags: JSON_THROW_ON_ERROR)['templates'];
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function templates(): array
    {
        $result = [];
        foreach (self::manifest() as $template) {
            $result[$template['id']] = [$template['id']];
        }

        return $result;
    }

    private function resolver(bool $withMenus = true): TemplateReferenceResolver
    {
        return new class($withMenus) implements TemplateReferenceResolver
        {
            /** @var list<string> */
            public array $calls = [];

            public function __construct(private readonly bool $withMenus) {}

            private function uuid(string $seed): string
            {
                $h = md5($seed);

                return substr($h, 0, 8).'-'.substr($h, 8, 4).'-4'.substr($h, 13, 3).'-a'.substr($h, 17, 3).'-'.substr($h, 20, 12);
            }

            public function media(string $asset): string
            {
                $this->calls[] = "media:{$asset}";

                return $this->uuid('media'.$asset);
            }

            public function banner(array $attributes): string
            {
                $this->calls[] = 'banner:'.$attributes['name'];

                return $this->uuid('banner'.json_encode($attributes));
            }

            public function menu(string $ref): ?string
            {
                return $this->withMenus ? $this->uuid('menu'.$ref) : null;
            }

            // B6: a store with products (with menus) or an empty one.
            public function product(string $source, int $index): ?string
            {
                $this->calls[] = "product:{$source}:{$index}";

                return $this->withMenus ? $this->uuid("product{$source}{$index}") : null;
            }

            // B8b: a store with a running coupon promotion (with menus) or none.
            public function promotion(string $ref): ?string
            {
                $this->calls[] = "promotion:{$ref}";

                return $this->withMenus ? $this->uuid("promotion{$ref}") : null;
            }
        };
    }

    private function newId(): callable
    {
        $n = 0;

        return function (string $prefix) use (&$n): string {
            return $prefix.'_t'.(++$n);
        };
    }

    public function test_the_manifest_lists_every_template_file_with_complete_metadata(): void
    {
        $manifest = self::manifest();
        $ids = array_column($manifest, 'id');
        $this->assertSame(array_values(array_unique($ids)), $ids, 'Template ids are unique.');

        $files = array_map(fn (string $f) => basename($f, '.json'), glob(self::directory().'/*.json'));
        $this->assertEqualsCanonicalizing([...$ids, 'manifest'], $files, 'Every template has a file and every file is listed.');

        foreach ($manifest as $t) {
            $this->assertMatchesRegularExpression('/^[a-z0-9-]{2,80}$/', $t['id']);
            // B7: `preview` (after the thumbnail) is optional.
            $keys = ['id', 'scope', 'preset', 'category', 'name', 'description', 'thumbnail', ...(array_key_exists('preview', $t) ? ['preview'] : []), 'allowed_in', 'requires'];
            $this->assertSame($keys, array_keys($t), $t['id']);
            $this->assertContains($t['scope'], ['section', 'page', 'site', 'popup'], $t['id']);
            // B8b: popup templates are applied as a new popup document only.
            if ($t['scope'] === 'popup') {
                $this->assertSame(['popup'], $t['allowed_in'], $t['id']);
                $this->assertNull($t['preset'], $t['id']);
            } else {
                $this->assertNotContains('popup', $t['allowed_in'], $t['id']);
            }
            $this->assertContains($t['preset'], [null, ...ThemePresets::KEYS], $t['id']);
            if ($t['preset'] === 'default') {
                $this->assertSame('site', $t['scope'], "{$t['id']}: the original look has a site template only");
            }
            // B7: a tall full-page JPEG for the site templates, null (or absent) for the others.
            $preview = $t['preview'] ?? null;
            if ($t['scope'] === 'site') {
                $this->assertTrue($preview === null || preg_match('#^/builder-templates/'.preg_quote($t['id'], '#').'-full\.jpg$#', $preview) === 1, "{$t['id']} preview");
            } else {
                $this->assertNull($preview, $t['id']);
            }
            $this->assertMatchesRegularExpression('/^[a-z]{3,20}$/', $t['category'], $t['id']);
            $this->assertNotSame('', trim($t['name']));
            $this->assertLessThanOrEqual(120, mb_strlen($t['name']));
            $this->assertGreaterThan(20, mb_strlen($t['description']), $t['id']);
            $this->assertLessThanOrEqual(300, mb_strlen($t['description']));
            if ($t['thumbnail'] !== null) {
                $this->assertMatchesRegularExpression('#^/builder-templates/'.preg_quote($t['id'], '#').'\.(webp|png)$#', $t['thumbnail']);
            }
            $this->assertNotEmpty($t['allowed_in'], $t['id']);
            $this->assertSame([], array_diff($t['allowed_in'], ElementRegistry::CONTEXTS), $t['id']);
            // B6: `products` — hotspots of a shop-the-look template need live products. P2a: `product`
            // — a campaign page made for one product (chosen when it is created).
            $this->assertSame([], array_diff($t['requires'], ['banners', 'menus', 'promotions', 'blog', 'products', 'product']), $t['id']);
        }

        // The library: ≥ 24 section templates, 6+ per preset and neutral ones; the five pages; one site per preset.
        $sections = array_filter($manifest, fn (array $t) => $t['scope'] === 'section');
        $this->assertGreaterThanOrEqual(24, count($sections));
        foreach (['vegan', 'handmade', 'classic', 'kids', 'fashion', 'electronics', 'grocery', 'beauty', 'furniture', 'computers', null] as $preset) {
            $this->assertGreaterThanOrEqual(6, count(array_filter($sections, fn (array $t) => $t['preset'] === $preset)), (string) $preset);
        }
        // K1: the kids look's sections, one per block of its homepage.
        $kids = array_column(array_filter($sections, fn (array $t) => $t['preset'] === 'kids'), 'category', 'id');
        $this->assertGreaterThanOrEqual(8, count($kids));
        foreach (['hero', 'promo', 'products', 'countdown', 'newsletter', 'categories', 'testimonials', 'features'] as $category) {
            $this->assertContains($category, $kids, "kids {$category}");
        }
        // B17: the festival packs' landing pages are checked in BuilderFestivalTemplatesTest.
        $pages = array_values(array_filter($manifest, fn (array $t) => $t['scope'] === 'page' && $t['category'] !== 'festival'));
        // P2a: four campaign page templates (category `landing`). B23c: four Bangladesh shop pages
        // (a Facebook ad order page, wholesale enquiry, delivery & returns, a home business's about us).
        $this->assertEqualsCanonicalizing(['about', 'contact', 'faq', 'sale', 'collection', 'landing', 'landing', 'landing', 'landing', 'landing', 'contact', 'faq', 'about'], array_column($pages, 'category'));
        $sites = array_values(array_filter($manifest, fn (array $t) => $t['scope'] === 'site'));
        // B7: one site per preset, the original look included, in the order the demo looks are shown.
        // B11: the five new looks after them.
        $this->assertSame(['site-kids', 'site-default', 'site-vegan', 'site-handmade', 'site-classic', 'site-fashion', 'site-electronics', 'site-grocery', 'site-beauty', 'site-furniture', 'site-computers'], array_column($sites, 'id'));
        $this->assertSame(['kids', 'default', 'vegan', 'handmade', 'classic', 'fashion', 'electronics', 'grocery', 'beauty', 'furniture', 'computers'], array_column($sites, 'preset'));
        $this->assertEqualsCanonicalizing(ThemePresets::KEYS, array_column($sites, 'preset'));
        foreach ($sites as $site) {
            $this->assertSame(['page', 'header', 'footer', 'zone'], $site['allowed_in']);
        }
        $this->assertSame('BerryKid Kids Store', $sites[0]['name']);
        $this->assertSame(ThemePresets::name('kids'), $sites[0]['name']);
        $this->assertSame('Original look', $sites[1]['name']);
        // Categories the editor groups by.
        foreach (['hero', 'features', 'categories', 'products', 'promo', 'testimonials', 'story', 'cta', 'newsletter', 'faq', 'countdown', 'brands', 'video'] as $category) {
            $this->assertNotEmpty(array_filter($sections, fn (array $t) => $t['category'] === $category), $category);
        }
    }

    #[DataProvider('templates')]
    public function test_the_template_is_valid_in_every_context_it_is_offered_in(string $id): void
    {
        $library = app(BuilderTemplateLibrary::class);
        $meta = $library->find($id);
        $content = $library->content($id);
        $this->assertSame(1, $content['schema_version']);

        if ($meta['scope'] === 'site') {
            $this->assertSame(['preset' => $meta['preset']], $content['theme']);
            $this->assertTrue(ThemePresets::exists($meta['preset']));
            $this->assertSame(array_keys(BuilderTemplateLibrary::SITE_PARTS), array_keys($content['parts']));
            $parts = array_map(fn (array $part) => $part['sections'], $content['parts']);
            $contexts = BuilderTemplateLibrary::SITE_PARTS;
        } else {
            // B8b: popup templates carry their settings (already canonical).
            $this->assertSame($meta['scope'] === 'popup' ? ['schema_version', 'popup', 'sections'] : ['schema_version', 'sections'], array_keys($content));
            if ($meta['scope'] === 'popup') {
                $this->assertSame($content['popup'], BuilderDocumentSchema::normalize(['schema_version' => 1, 'popup' => $content['popup'], 'sections' => []], 'popup')['popup'], $id);
            }
            $parts = ['sections' => $content['sections']];
            $contexts = null;
        }

        $allIds = [];
        foreach ($parts as $part => $sections) {
            $this->assertNotEmpty($sections, "{$id} {$part}");
            foreach (PortableTemplate::nodeIds($sections) as $nodeId) {
                $this->assertIsString($nodeId);
                $this->assertMatchesRegularExpression('/'.BuilderDocumentSchema::ID_PATTERN.'/', $nodeId);
                $allIds[] = $nodeId;
            }
            $this->assertPortable($id, $sections);

            foreach ($contexts === null ? $meta['allowed_in'] : [$contexts[$part]] as $context) {
                foreach ([true, false] as $withMenus) {
                    $resolver = $this->resolver($withMenus);
                    $concrete = PortableTemplate::concrete($sections, $resolver, $this->newId());
                    try {
                        $document = BuilderDocumentSchema::normalize(['schema_version' => 1, 'sections' => $concrete], $context);
                    } catch (InvalidBuilderDocument $e) {
                        $this->fail("{$id} ({$part}) is invalid in {$context}: ".json_encode($e->errors, JSON_UNESCAPED_SLASHES));
                    }
                    $this->assertNotEmpty($document['sections']);
                    if ($withMenus) {
                        $this->assertCount(count($sections), $document['sections']);
                        $this->assertSame(count(PortableTemplate::nodeIds($sections)), count(PortableTemplate::nodeIds($concrete)), "{$id}: nothing is dropped with menus");
                        // Every photo (banner photos included) goes through the resolver.
                        $this->assertEqualsCanonicalizing(
                            array_map(fn (string $a) => "media:{$a}", PortableTemplate::assets($sections)),
                            array_values(array_unique(array_filter($resolver->calls, fn (string $c) => str_starts_with($c, 'media:')))),
                        );
                        $this->assertCount(count(PortableTemplate::banners($sections)), array_filter($resolver->calls, fn (string $c) => str_starts_with($c, 'banner:')));
                    }
                    // No portable reference survives.
                    $json = json_encode($concrete);
                    $this->assertStringNotContainsString('"asset"', $json);
                    $this->assertStringNotContainsString('"menu_ref"', $json);
                    $this->assertStringNotContainsString('"product_ref"', $json);
                    $this->assertStringNotContainsString('"promotion_ref"', $json);
                    $this->assertStringNotContainsString('"when_menu"', $json);
                    $this->assertStringNotContainsString('"banner":', $json);
                }
            }
        }
        $this->assertSame(array_values(array_unique($allIds)), $allIds, "{$id}: node ids are unique within the template");

        if ($meta['scope'] !== 'site') {
            // Offered exactly where it is valid among page, content page and shop zones.
            $all = $content['sections'];
            foreach (['page', 'cms', 'zone'] as $context) {
                $valid = true;
                try {
                    BuilderDocumentSchema::normalize(['schema_version' => 1, 'sections' => PortableTemplate::concrete($all, $this->resolver(), $this->newId())], $context);
                } catch (InvalidBuilderDocument) {
                    $valid = false;
                }
                if (! $valid) {
                    $this->assertNotContains($context, $meta['allowed_in'], $id);
                }
            }
        }

        // `requires` names what the template needs.
        $json = json_encode($content);
        $this->assertSame(str_contains($json, '"banner":{'), in_array('banners', $meta['requires'], true), "{$id} banners");
        $this->assertSame(str_contains($json, '"menu_ref"'), in_array('menus', $meta['requires'], true), "{$id} menus");
        // B8a: a flash sale bar needs a running flash sale too.
        // B8b: so does a discount naming the store's running coupon.
        $this->assertSame(str_contains($json, '"type":"hot_deals"') || str_contains($json, '"type":"flash_sale_bar"') || str_contains($json, '"promotion_ref"'), in_array('promotions', $meta['requires'], true), "{$id} promotions");
        $this->assertSame(str_contains($json, '"type":"blog_posts"'), in_array('blog', $meta['requires'], true), "{$id} blog");
        $this->assertSame(str_contains($json, '"product_ref"'), in_array('products', $meta['requires'], true), "{$id} products");
        // P2a: made for one product (product references to the campaign page's product).
        $this->assertSame(str_contains($json, '"source":"landing"'), in_array('product', $meta['requires'], true), "{$id} product");
    }

    public function test_menu_references_are_resolved_or_left_out(): void
    {
        $library = app(BuilderTemplateLibrary::class);
        $footer = $library->sections('site-vegan', 'footer');
        $types = fn (array $sections) => PortableTemplate::elementTypes($sections);

        $with = PortableTemplate::concrete($footer, $this->resolver(true), $this->newId());
        $without = PortableTemplate::concrete($footer, $this->resolver(false), $this->newId());
        $this->assertContains('menu', $types($with));
        $this->assertNotContains('menu', $types($without));
        // The "Information" heading goes with its menu; the rest of the footer stays.
        $headings = fn (array $sections) => count(array_filter(json_decode((string) json_encode($sections), true)[0]['columns'][1]['elements'], fn (array $e) => $e['type'] === 'heading'));
        $this->assertSame(1, $headings($with));
        $this->assertSame(0, $headings($without));
        $this->assertContains('copyright', $types($without));

        // A header without a main menu keeps its first row only.
        $header = $library->sections('site-classic', 'header');
        $this->assertCount(2, PortableTemplate::concrete($header, $this->resolver(true), $this->newId()));
        $this->assertCount(1, PortableTemplate::concrete($header, $this->resolver(false), $this->newId()));
    }

    /**
     * B7: the original look — a general-purpose home on the default preset, photos from several
     * demo sets, every heading and banner with Bangla.
     */
    public function test_the_original_look_site_template(): void
    {
        $library = app(BuilderTemplateLibrary::class);
        $this->assertSame('site-default', $library->site('default')['id']);
        $content = $library->content('site-default');
        $this->assertSame(['preset' => 'default'], $content['theme']);
        $theme = ThemePresets::theme('default');
        $this->assertSame(['standard', 'columns', 'standard'], [$theme['layout']['header_style'], $theme['layout']['footer_style'], $theme['layout']['card_style']]);

        $home = $library->sections('site-default', 'page');
        $this->assertSame(
            ['hero_slider', 'features_strip', 'category_strip', 'product_grid', 'banner_grid', 'product_carousel', 'hot_deals', 'testimonials', 'blog_posts', 'newsletter'],
            array_map(fn (array $s) => $s['columns'][0]['elements'][0]['type'], $home),
        );
        // Photos from more than one demo set; no shop-specific (grocery, kids-only) wording.
        $sets = array_unique(array_map(fn (string $a) => explode('/', $a)[0], PortableTemplate::assets($home)));
        $this->assertGreaterThanOrEqual(3, count($sets));
        $copy = preg_replace('/"asset":"[^"]*"/', '', (string) json_encode($content['parts']));
        $this->assertDoesNotMatchRegularExpression('/vegan|organic|farm|grocer|plant-based|vegetable|baby|nursery/i', $copy);

        // Bangla for every titled wrapped element and every banner.
        foreach (PortableTemplate::banners($home) as $banner) {
            $this->assertNotEmpty($banner['translations']['bn']['title'] ?? null, $banner['name']);
        }
        BuilderDocumentSchema::walk(['sections' => $home], function (array $node, string $path, string $kind) {
            if ($kind === 'element' && is_string($node['props']['title'] ?? null)) {
                $this->assertNotEmpty($node['translations']['bn']['title'] ?? null, $node['type']);
            }
        });
        foreach (['header', 'footer', 'zone'] as $context) {
            $this->assertStringContainsString('"bn"', (string) json_encode($library->sections('site-default', $context)), $context);
        }
    }

    /**
     * B11: the five new looks — a site template named after its preset whose home follows the demo
     * store's homepage, with Bangla on every titled element and banner, photos of its own demo set
     * only; 6–10 section templates each, without thumbnails (only the site templates have a
     * thumbnail and a tall preview).
     */
    public function test_the_b11_looks(): void
    {
        $library = app(BuilderTemplateLibrary::class);
        foreach (['fashion', 'electronics', 'grocery', 'beauty', 'furniture', 'computers'] as $preset) {
            $site = $library->site($preset);
            $this->assertSame("site-{$preset}", $site['id']);
            $this->assertSame(ThemePresets::name($preset), $site['name']);
            $this->assertSame(["/builder-templates/site-{$preset}.png", "/builder-templates/site-{$preset}-full.jpg"], [$site['thumbnail'], $site['preview']]);

            $data = require database_path("seeders/demo-themes/{$preset}.php");
            $home = $library->sections("site-{$preset}", 'page');
            $this->assertSame(array_column($data['sections'], 'type'), array_map(fn (array $s) => $s['columns'][0]['elements'][0]['type'], $home), $preset);
            $this->assertGreaterThanOrEqual(8, count($home));
            $this->assertLessThanOrEqual(12, count($home));
            $sets = array_values(array_unique(array_map(fn (string $a) => explode('/', $a)[0], PortableTemplate::assets($library->content("site-{$preset}")['parts']['home']['sections']))));
            $this->assertSame([$preset], $sets, "{$preset}: photos of its own demo set");
            foreach (PortableTemplate::banners($home) as $banner) {
                $this->assertNotEmpty($banner['translations']['bn']['title'] ?? null, $banner['name']);
            }
            BuilderDocumentSchema::walk(['sections' => $home], function (array $node, string $path, string $kind) use ($preset) {
                if ($kind === 'element' && is_string($node['props']['title'] ?? null)) {
                    $this->assertNotEmpty($node['translations']['bn']['title'] ?? null, "{$preset} {$node['type']}");
                }
            });
            foreach (['header', 'footer', 'zone'] as $context) {
                $this->assertStringContainsString('"bn"', (string) json_encode($library->sections("site-{$preset}", $context)), "{$preset} {$context}");
            }

            $sections = array_values(array_filter($library->all(), fn (array $t) => $t['scope'] === 'section' && $t['preset'] === $preset));
            $this->assertGreaterThanOrEqual(6, count($sections), $preset);
            $this->assertLessThanOrEqual(10, count($sections), $preset);
            foreach ($sections as $t) {
                $this->assertStringStartsWith("{$preset}-", $t['id']);
                $this->assertNull($t['thumbnail'], "{$t['id']}: section templates of the new looks have no thumbnail");
                $this->assertNull($t['preview'], $t['id']);
            }
            $categories = array_column($sections, 'category');
            foreach (['hero', 'products', 'categories'] as $category) {
                $this->assertContains($category, $categories, "{$preset} {$category}");
            }
        }
    }

    /**
     * No ids of any organization; catalog data from sources only; every photo ships with the code.
     *
     * @param  list<array<string, mixed>>  $sections
     */
    private function assertPortable(string $id, array $sections): void
    {
        $library = app(BuilderTemplateLibrary::class);
        $json = (string) json_encode($sections);
        $this->assertDoesNotMatchRegularExpression('/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i', $json, "{$id} names no record ids");
        foreach (['menu_id', 'product_id', 'item_id', 'category_id', 'promotion_id', 'media_id', 'avatar_media_id', 'image_media_id'] as $key) {
            // Present only as null (or, for media, as an asset).
            preg_match_all('/"'.$key.'":(\{[^}]*\}|[^,}\]]+)/', $json, $m);
            foreach ($m[1] as $value) {
                $this->assertTrue($value === 'null' || str_starts_with($value, '{"asset":'), "{$id}: {$key} = {$value}");
            }
        }
        $this->assertStringNotContainsString('"source":"manual"', $json, $id);
        $this->assertStringNotContainsString('"source":"category"', $json, $id);
        $this->assertStringNotContainsString('"custom_html"', $json, $id);

        foreach (PortableTemplate::assets($sections) as $asset) {
            $this->assertMatchesRegularExpression(PortableTemplate::ASSET_PATTERN, $asset);
            $this->assertNotNull($library->assetPath($asset), "{$id}: {$asset} exists");
            $this->assertNotNull($library->assetAlt($asset), "{$id}: {$asset} has alt text");
            $this->assertLessThanOrEqual(5 * 1024 * 1024, filesize((string) $library->assetPath($asset)));
        }
        foreach (PortableTemplate::banners($sections) as $banner) {
            $validator = Validator::make($banner, PortableTemplate::bannerRules());
            $this->assertFalse($validator->fails(), "{$id}: banner {$banner['name']}: ".json_encode($validator->errors()->toArray()));
            $this->assertSame([], array_diff(array_keys($banner), [...PortableTemplate::BANNER_FIELDS, 'image', 'mobile_image']), $id);
        }
    }
}
