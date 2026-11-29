<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * B22b: the product page layout end to end — `product_layout` documents and their versions for
 * a category or a product (target checks, the shared allowance, tenant isolation), publish /
 * versions, `layout` in the product detail API (product → nearest category → all products;
 * drafts for staff previews; refreshed on publish and delete), "Start from the current layout"
 * with the product zones copied in, and the canvas' preview product.
 */
class StoreBuilderB22bTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const START = '/api/v1/storefront/builder/product-layouts/start';

    private const PREVIEW = '/api/v1/storefront/builder/preview-product';

    private const STORE = 'http://berry.test/api/v1/store';

    /** @var array<string, mixed> */
    private array $t;

    /** @var array<string, string> */
    private array $ids = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
        $org = $this->t['organization'];
        $apparel = $this->category($org, 'Apparel');
        $shirts = $this->category($org, 'Shirts', $apparel);
        $unit = $this->t['unit']->id;
        $oxford = $this->makeProduct($unit, 'Oxford Shirt', [['OXF', '900.00']], ['category_id' => $shirts, 'track_stock' => false]);
        $tee = $this->makeProduct($unit, 'Plain Tee', [['TEE', '300.00']], ['category_id' => $apparel, 'track_stock' => false]);
        $mug = $this->makeProduct($unit, 'Mug', [['MUG', '250.00']], ['track_stock' => false]);
        foreach ([$oxford, $tee, $mug] as $product) {
            $this->publish($product['id']);
        }
        $this->ids = ['apparel' => $apparel, 'shirts' => $shirts, 'oxford' => $oxford['id'], 'tee' => $tee['id'], 'mug' => $mug['id']];
    }

    private function create(string $key, string $title = 'Product page', string $kind = 'product_layout'): TestResponse
    {
        return $this->postJson(self::DOCS, ['kind' => $kind, 'key' => $key, 'title' => $title]);
    }

    /**
     * @param  list<array<string, mixed>>  $elements
     * @param  array<string, mixed>  $extra  document keys
     */
    private function save(string $id, array $elements, array $extra = []): TestResponse
    {
        $revision = $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.draft_revision');

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => $extra + ['schema_version' => 1, 'sections' => [[
            'id' => 's_main', 'type' => 'section',
            'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => $elements]],
        ]]]]);
    }

    /**
     * @return array<string, mixed>
     */
    private static function heading(string $text, string $id = 'e_head'): array
    {
        return ['id' => $id, 'type' => 'heading', 'props' => ['text' => $text, 'level' => 2]];
    }

    /**
     * A product layout (or a zone) with a heading, published.
     */
    private function published(string $key, string $heading, string $kind = 'product_layout'): string
    {
        $id = $this->create($key, $heading, $kind)->assertCreated()->json('data.id');
        $elements = $kind === 'product_layout'
            ? [self::heading($heading), ['id' => 'e_title', 'type' => 'product_title', 'props' => []]]
            : [self::heading($heading)];
        $this->save($id, $elements)->assertOk();
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();

        return $id;
    }

    /**
     * The heading of the product page's layout (null: none).
     */
    private function layoutHeading(string $slug, string $query = ''): ?string
    {
        $layout = $this->getJson(self::STORE."/products/{$slug}".($query === '' ? '' : '?'.$query))->assertOk()->json('data.layout');

        return $layout === null ? null : $layout['sections'][0]['columns'][0]['elements'][0]['props']['text'];
    }

    public function test_layout_keys_need_a_category_or_product_of_the_store_and_share_the_allowance(): void
    {
        $all = $this->create('product_layout')->assertCreated();
        $this->assertSame(['product_layout', 'product_layout', null, null], [$all->json('data.kind'), $all->json('data.key'), $all->json('data.zone'), $all->json('data.target')]);
        $this->assertSame(['schema_version' => 1, 'sections' => []], $all->json('data.content'));
        $this->create('product_layout')->assertStatus(409)->assertJsonPath('error.code', 'DOCUMENT_EXISTS');
        $category = $this->create('product_layout@category:'.strtoupper($this->ids['apparel']))->assertCreated();
        $this->assertSame("product_layout@category:{$this->ids['apparel']}", $category->json('data.key'), 'Stored lower-case.');
        $this->assertSame(['type' => 'category', 'id' => $this->ids['apparel'], 'name' => 'Apparel'], $category->json('data.target'));
        $this->create("product_layout@category:{$this->ids['apparel']}")->assertStatus(409);
        $this->create('product_layout@category:'.Str::uuid())->assertUnprocessable()->assertJsonPath('error.code', 'ZONE_TARGET_NOT_FOUND');
        $this->create("product_layout@product:{$this->ids['apparel']}")->assertUnprocessable()->assertJsonPath('error.code', 'ZONE_TARGET_NOT_FOUND');
        foreach (["product_layout@brand:{$this->ids['apparel']}", 'product_layout@category:', 'product_layouts', 'zone:product.after'] as $key) {
            $this->create($key)->assertUnprocessable()->assertJsonValidationErrors(['key'], 'error.details');
        }
        $this->create('product_layout', 'Wrong kind', 'zone')->assertUnprocessable()->assertJsonValidationErrors(['key'], 'error.details');

        // The list and the canvas data: a product version previews on its product.
        $product = $this->create("product_layout@product:{$this->ids['tee']}")->assertCreated()->json('data');
        $this->assertSame('http://berry.test/product/plain-tee?preview=draft', $product['preview_url']);
        $this->assertSame('plain-tee', $this->getJson(self::DOCS."/{$product['id']}")->json('data.preview_product.slug'));
        $list = array_column($this->getJson(self::DOCS)->assertOk()->json('data'), null, 'key');
        $this->assertSame(['type' => 'product', 'id' => $this->ids['tee'], 'name' => 'Plain Tee'], $list["product_layout@product:{$this->ids['tee']}"]['target']);
        $this->assertNotNull($list['product_layout']['preview_url']);
        $this->assertDatabaseHas('audit_logs', ['action' => 'storefront.builder_created', 'subject_id' => $product['id']]);

        // Another store's category or product is not a target.
        $other = $this->openStore('Other Shop', 'other.test');
        $foreign = $this->makeProduct($other['unit']->id, 'Foreign Tea', [['FT', '10.00']]);
        $this->actingAsUser($this->t['admin']);
        $this->create("product_layout@product:{$foreign['id']}")->assertUnprocessable()->assertJsonPath('error.code', 'ZONE_TARGET_NOT_FOUND');

        // Product layout versions and zone versions share the 100 versions.
        $this->inTenant($this->t['organization'], function () {
            foreach (range(1, BuilderDocument::MAX_TARGETED_ZONES - 2) as $i) {
                BuilderDocument::query()->create(['kind' => BuilderDocument::KIND_ZONE, 'key' => 'zone:product.bottom@product:'.Str::uuid(), 'title' => "Version {$i}"]);
            }
        });
        $this->create("product_layout@product:{$this->ids['mug']}")->assertUnprocessable()->assertJsonPath('error.code', 'ZONE_VERSION_LIMIT');
        $this->postJson(self::DOCS, ['kind' => 'zone', 'key' => "zone:product.after@product:{$this->ids['mug']}", 'title' => 'Zone'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'ZONE_VERSION_LIMIT');
    }

    public function test_the_most_specific_published_layout_wins_and_publishing_refreshes_it(): void
    {
        $this->assertNull($this->layoutHeading('oxford-shirt'), 'No layout: the standard product page.');

        $all = $this->published('product_layout', 'Layout · everyone');
        $this->published("product_layout@category:{$this->ids['apparel']}", 'Layout · apparel');
        $this->published("product_layout@product:{$this->ids['oxford']}", 'Layout · oxford');
        $draft = $this->create("product_layout@product:{$this->ids['tee']}")->assertCreated()->json('data.id');
        $this->save($draft, [self::heading('Layout · tee (draft)')])->assertOk();
        $this->published('zone:product.after', 'Zone · after', 'zone');
        $this->app['auth']->forgetGuards();

        $this->assertSame('Layout · oxford', $this->layoutHeading('oxford-shirt'));
        $this->assertSame('Layout · apparel', $this->layoutHeading('plain-tee'), 'A version never published does not show.');
        $this->assertSame('Layout · everyone', $this->layoutHeading('mug'));
        $product = $this->getJson(self::STORE.'/products/oxford-shirt')->assertOk()->json('data');
        $this->assertSame("product_layout@product:{$this->ids['oxford']}", $product['layout']['document']['key']);
        $this->assertTrue($product['layout']['document']['quick_buy_bar']);
        $this->assertSame('product_title', $product['layout']['sections'][0]['columns'][0]['elements'][1]['type']);
        // The zones are still returned with a layout.
        $this->assertSame('Zone · after', $product['zones']['product.after']['sections'][0]['columns'][0]['elements'][0]['props']['text']);
        $this->assertArrayNotHasKey('quick_buy_bar', $product['zones']['product.after']['document']);

        // Staff draft preview: every existing layout counts, with its draft; visitors never see drafts.
        $this->actingAsUser($this->t['admin']);
        $this->assertSame('Layout · tee (draft)', $this->layoutHeading('plain-tee', 'preview=draft'));
        $this->app['auth']->forgetGuards();
        $this->assertSame('Layout · apparel', $this->layoutHeading('plain-tee', 'preview=draft'));

        // A new version (quick-buy bar off) shows at once; versions are kept.
        $this->actingAsUser($this->t['admin']);
        $this->save($all, [self::heading('Layout · everyone v2'), ['id' => 'e_buy', 'type' => 'product_buy', 'props' => []]], ['quick_buy_bar' => false])->assertOk();
        $this->postJson(self::DOCS."/{$all}/publish")->assertOk()->assertJsonPath('data.published.number', 2);
        $this->assertCount(2, $this->getJson(self::DOCS."/{$all}/versions")->assertOk()->json('data'));
        $this->app['auth']->forgetGuards();
        $mug = $this->getJson(self::STORE.'/products/mug')->assertOk()->json('data.layout');
        $this->assertSame(['Layout · everyone v2', false], [$mug['sections'][0]['columns'][0]['elements'][0]['props']['text'], $mug['document']['quick_buy_bar']]);

        // Deleting the product's version: back to the category's; deleting all: no layout.
        $this->actingAsUser($this->t['admin']);
        $oxford = collect($this->getJson(self::DOCS)->json('data'))->firstWhere('key', "product_layout@product:{$this->ids['oxford']}")['id'];
        $this->deleteJson(self::DOCS."/{$oxford}")->assertNoContent();
        $this->deleteJson(self::DOCS."/{$all}")->assertNoContent();
        $this->app['auth']->forgetGuards();
        $this->assertSame('Layout · apparel', $this->layoutHeading('oxford-shirt'));
        $this->assertNull($this->layoutHeading('mug'));
    }

    public function test_layouts_stay_inside_their_store(): void
    {
        $this->published('product_layout', 'Berry layout');
        $berry = $this->inTenant($this->t['organization'], fn () => BuilderDocument::query()->where('key', 'product_layout')->value('id'));

        $other = $this->openStore('Other Shop', 'other.test');
        $tea = $this->makeProduct($other['unit']->id, 'Tea', [['TEA', '50.00']], ['track_stock' => false]);
        $this->publish($tea['id']);
        $this->app['auth']->forgetGuards();
        $this->assertNull($this->getJson('http://other.test/api/v1/store/products/tea')->assertOk()->json('data.layout'));

        $this->actingAsUser($other['admin']);
        $this->getJson(self::DOCS."/{$berry}")->assertNotFound();
        $this->deleteJson(self::DOCS."/{$berry}")->assertNotFound();
        $this->assertNotContains('product_layout', collect($this->getJson(self::DOCS)->json('data'))->pluck('key')->all());
        // Their own layout is theirs.
        $this->postJson(self::START)->assertCreated();

        // Staff without storefront.manage cannot add or start layouts.
        $this->actingAsUser($this->createUserWithRole($this->t['organization'], SystemRole::Cashier));
        $this->create("product_layout@product:{$this->ids['mug']}")->assertForbidden();
        $this->postJson(self::START)->assertForbidden();
    }

    public function test_start_from_the_current_layout_copies_the_zones_into_their_places(): void
    {
        // Zones today: below the price for shirts, after the details for apparel, at the end for everyone.
        $below = $this->create("zone:product.below_price@category:{$this->ids['shirts']}", 'Below', 'zone')->json('data.id');
        $this->save($below, [self::heading('Free returns', 'e_free'), ['id' => 'e_note', 'type' => 'text', 'props' => ['html' => '<p>30 days</p>']]])->assertOk();
        $this->postJson(self::DOCS."/{$below}/publish")->assertOk();
        $this->published("zone:product.after@category:{$this->ids['apparel']}", 'After · apparel', 'zone');
        $this->published('zone:product.after', 'After · everyone', 'zone');
        $this->published('zone:product.bottom', 'Bottom · everyone', 'zone');
        // A draft-only zone version is not on today's page.
        $this->create("zone:product.bottom@product:{$this->ids['oxford']}", 'Draft', 'zone')->assertCreated();

        $started = $this->postJson(self::START, ['target' => ['type' => 'product', 'id' => strtoupper($this->ids['oxford'])]])->assertCreated()->json('data');
        $this->assertSame(["product_layout@product:{$this->ids['oxford']}", 'Product page · Oxford Shirt', null], [$started['key'], $started['title'], $started['published']]);
        $this->assertSame('oxford-shirt', $started['preview_product']['slug']);
        $sections = $started['content']['sections'];
        $types = fn (array $section) => array_map(fn (array $column) => array_column($column['elements'], 'type'), $section['columns']);
        $this->assertSame([['product_breadcrumbs']], $types($sections[0]));
        $this->assertSame([['product_gallery'], ['product_rating', 'product_title', 'product_price', 'heading', 'text', 'product_buy', 'product_wishlist', 'product_meta', 'product_share']], $types($sections[1]));
        $this->assertSame([['product_details']], $types($sections[2]));
        $this->assertSame('After · apparel', $sections[3]['columns'][0]['elements'][0]['props']['text'], 'The nearest category\'s version.');
        $this->assertSame([['product_frequently_bought', 'product_related']], $types($sections[4]));
        $this->assertSame([['product_recently_viewed']], $types($sections[5]));
        $this->assertSame('Bottom · everyone', $sections[6]['columns'][0]['elements'][0]['props']['text']);
        $this->assertCount(7, $sections);
        $this->assertSame(['base' => 50, 'mobile' => 100], $sections[1]['columns'][0]['width']);
        $this->assertSame('Free returns', $sections[1]['columns'][1]['elements'][3]['props']['text']);
        // Fresh ids for everything copied.
        $ids = [];
        array_walk_recursive($sections, function ($value, $key) use (&$ids) {
            if ($key === 'id') {
                $ids[] = $value;
            }
        });
        $this->assertSame(count($ids), count(array_unique($ids)));
        foreach (['e_free', 'e_note', 's_main', 'c_main', 'e_head'] as $copied) {
            $this->assertNotContains($copied, $ids);
        }
        $audit = DB::table('audit_logs')->where('action', 'storefront.builder_created')->where('subject_id', $started['id'])->first();
        $this->assertSame('current', json_decode((string) $audit->new_values, true)['from']);

        // Once per key; the same layout again is 409 (open it instead).
        $this->postJson(self::START, ['target' => ['type' => 'product', 'id' => $this->ids['oxford']]])->assertStatus(409)->assertJsonPath('error.code', 'DOCUMENT_EXISTS');

        // All products: the all-products zones only; it publishes as it is.
        $all = $this->postJson(self::START)->assertCreated()->json('data');
        $this->assertSame(['product_layout', 'Product page'], [$all['key'], $all['title']]);
        $this->assertSame('After · everyone', $all['content']['sections'][3]['columns'][0]['elements'][0]['props']['text']);
        $this->assertSame(['product_rating', 'product_title', 'product_price', 'product_buy', 'product_wishlist', 'product_meta', 'product_share'], array_column($all['content']['sections'][1]['columns'][1]['elements'], 'type'));
        $this->postJson(self::DOCS."/{$all['id']}/publish")->assertOk();

        // A category without its own zones falls back like the storefront; unknown targets are refused.
        $empty = $this->category($this->t['organization'], 'Empty');
        $category = $this->postJson(self::START, ['target' => ['type' => 'category', 'id' => $empty]])->assertCreated()->json('data');
        $this->assertSame('After · everyone', $category['content']['sections'][3]['columns'][0]['elements'][0]['props']['text']);
        $this->postJson(self::START, ['target' => ['type' => 'category', 'id' => (string) Str::uuid()]])->assertUnprocessable()->assertJsonPath('error.code', 'ZONE_TARGET_NOT_FOUND');
        $this->postJson(self::START, ['target' => ['type' => 'brand', 'id' => $empty]])->assertUnprocessable();
        $this->postJson(self::START, ['target' => ['type' => 'product']])->assertUnprocessable();
    }

    public function test_the_canvas_previews_any_product_of_the_store_with_the_draft_layout(): void
    {
        $layout = $this->published('product_layout', 'Layout live');
        $this->save($layout, [self::heading('Layout draft')])->assertOk();
        $hidden = $this->makeProduct($this->t['unit']->id, 'Secret Shirt', [['SEC', '500.00']], ['category_id' => $this->ids['shirts'], 'track_stock' => false]);
        $this->publish($hidden['id'], ['is_published' => false]);

        $preview = $this->getJson(self::PREVIEW.'?slug=secret-shirt&lang=en')->assertOk()->assertHeader('Cache-Control', 'no-store, private')->json('data');
        $this->assertSame(['Secret Shirt', 'Layout draft'], [$preview['name'], $preview['layout']['sections'][0]['columns'][0]['elements'][0]['props']['text']]);
        $this->assertArrayHasKey('zones', $preview);
        $this->assertArrayHasKey('preview_state', $preview);
        $this->assertSame('Layout draft', $this->getJson(self::PREVIEW.'?slug=oxford-shirt')->json('data.layout.sections.0.columns.0.elements.0.props.text'));
        // Visitors still see the published layout; hidden products stay hidden.
        $this->app['auth']->forgetGuards();
        $this->assertSame('Layout live', $this->layoutHeading('oxford-shirt'));
        $this->getJson(self::STORE.'/products/secret-shirt')->assertNotFound();

        $this->actingAsUser($this->t['admin']);
        $this->getJson(self::PREVIEW.'?slug=no-such-product')->assertNotFound();
        $this->getJson(self::PREVIEW)->assertUnprocessable();

        // Another store's product is not found; staff without storefront.view may not preview.
        $other = $this->openStore('Other Shop', 'other.test');
        $tea = $this->makeProduct($other['unit']->id, 'Tea', [['TEA', '50.00']], ['track_stock' => false]);
        $this->publish($tea['id']);
        $this->actingAsUser($this->t['admin']);
        $this->getJson(self::PREVIEW.'?slug=tea')->assertNotFound();
        $this->actingAsUser($other['admin']);
        $this->getJson(self::PREVIEW.'?slug=tea')->assertOk()->assertJsonPath('data.layout', null);
        $this->getJson(self::PREVIEW.'?slug=oxford-shirt')->assertNotFound();
        $this->actingAsUser($this->createUserWithRole($this->t['organization'], SystemRole::Cashier));
        $this->getJson(self::PREVIEW.'?slug=oxford-shirt')->assertForbidden();
    }

    public function test_the_layout_takes_any_shop_area_element_and_refuses_a_second_buy_block(): void
    {
        $id = $this->create('product_layout')->assertCreated()->json('data.id');
        $this->save($id, [
            ['id' => 'e_buy', 'type' => 'product_buy', 'props' => ['full_width_button' => true]],
            ['id' => 'e_buy2', 'type' => 'product_buy', 'props' => []],
        ])->assertUnprocessable()->assertJsonPath('error.code', 'DOCUMENT_INVALID')
            ->assertJsonPath('error.details.errors.0.code', 'PRODUCT_BUY_DUPLICATE');
        $this->save($id, [
            ['id' => 'e_buy', 'type' => 'product_buy', 'props' => ['full_width_button' => true]],
            ['id' => 'e_trust', 'type' => 'trust_badges', 'props' => []],
            self::heading('Hello'),
        ], ['quick_buy_bar' => false])->assertOk();
        $render = $this->getJson(self::DOCS."/{$id}/render")->assertOk()->json('data');
        $this->assertFalse($render['document']['quick_buy_bar']);
        $this->assertTrue($this->getJson(self::DOCS."/{$id}")->json('data.content.quick_buy_bar') === false);

        // Product blocks are refused elsewhere.
        $zone = $this->create('zone:product.after', 'Zone', 'zone')->json('data.id');
        $this->save($zone, [['id' => 'e_buy', 'type' => 'product_buy', 'props' => []]])->assertUnprocessable()
            ->assertJsonPath('error.details.errors.0.code', 'ELEMENT_NOT_ALLOWED');
        $home = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'home', 'title' => 'Home'])->json('data.id');
        $this->save($home, [self::heading('Home')], ['quick_buy_bar' => false])->assertUnprocessable();
    }
}
