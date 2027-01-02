<?php

namespace Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\Organizations\Application\Actions\ProvisionOrganization;
use App\Modules\Organizations\Application\DTOs\ProvisionOrganizationData;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use Database\Seeders\DatabaseSeeder;
use Database\Seeders\DemoCatalogSeeder;
use Database\Seeders\DemoCheckoutSeeder;
use Database\Seeders\DemoLandingSeeder;
use Database\Seeders\DemoProductPageSeeder;
use Database\Seeders\DemoPromotionsSeeder;
use Database\Seeders\DemoSocialSeeder;
use Database\Seeders\DemoStockSeeder;
use Database\Seeders\DemoThemesSeeder;
use Database\Seeders\DemoVariantsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

/**
 * T2: DemoThemesSeeder builds four complete demo stores (K1 added Little Sprouts) in their own organizations, leaves
 * other organizations alone, runs only once per store and never in production; the demo
 * gallery lists them; a demo store takes a real order through the public API.
 */
class DemoThemesSeederTest extends TestCase
{
    use ActsAsShopper, RefreshDatabase;

    /** Tables whose rows belong to one organization, compared before and after seeding. */
    private const TENANT_TABLES = [
        'products', 'product_variants', 'categories', 'stock_movements', 'promotions', 'storefront_domains', 'orders',
        'media', 'customers', 'homepage_sections', 'menus', 'cms_pages', 'banners',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
        Storage::fake((string) config('media.disk'));
        // P2b: generated product feeds.
        Storage::fake('local');
        Notification::fake();
        config(['pos.checkout_rate_limit' => 1000]);
    }

    public function test_it_builds_the_demo_stores_and_leaves_other_organizations_alone(): void
    {
        $demoMart = $this->demoMart();
        $before = $this->tenantCounts($demoMart->id);

        $started = microtime(true);
        $this->seed(DemoThemesSeeder::class);
        $seconds = microtime(true) - $started;
        fwrite(STDERR, sprintf("\n  DemoThemesSeeder: %.1f s\n", $seconds));

        // Isolation: Demo Mart is exactly as it was.
        $this->assertSame($before, $this->tenantCounts($demoMart->id));

        foreach (DemoThemesSeeder::STORES as $key) {
            $data = require DemoThemesSeeder::path("{$key}.php");
            $this->assertStore($key, $data);
        }

        // A second run creates nothing.
        $totals = $this->totals();
        $this->seed(DemoThemesSeeder::class);
        $this->assertSame($totals, $this->totals());

        // P1a: photos per colour and size guides on Classic Shop and Little Sprouts.
        $this->seed(DemoVariantsSeeder::class);
        $this->assertSame($totals, $this->totals(), 'DemoVariantsSeeder skips stores that already have them.');
        // Classic Shop, Little Sprouts and (B11) Loom & Lane have two each.
        $this->assertSame(6, DB::table('size_guides')->count());
        $tote = $this->getJson('http://classic.shop.localhost/api/v1/store/products/leather-tote')->assertOk()->json('data');
        $this->assertSame(['Colour', 'image'], [$tote['photo_option'], $tote['options'][0]['display']]);
        $this->assertSame([1, 1], array_map(fn (array $v) => count($v['image_ids']), $tote['options'][0]['values']));
        $this->assertSame('Clothing size guide', $this->getJson('http://classic.shop.localhost/api/v1/store/products/oxford-shirt')->json('data.size_guide.title'));
        $dino = $this->getJson('http://kids.shop.localhost/api/v1/store/products/dino-night-light')->assertOk()->json('data');
        $this->assertSame(['Peach', 'Mint'], array_column($dino['options'][0]['values'], 'value'));
        $this->assertNotNull($dino['options'][0]['values'][1]['image'], 'The mint photo is a tinted copy.');
        $guide = $this->getJson('http://kids.shop.localhost/api/v1/store/products/strawberry-dress?lang=bn')->json('data.size_guide');
        $this->assertSame('শিশুদের পোশাকের মাপের গাইড', $guide['title']);
        $this->assertSame('৬–১২ মাস', $guide['rows'][2]['cells']['age']);

        // P1b: answered questions on two products per store (three on the first four), and "frequently bought together" from the demo orders and counter sale.
        $this->assertSame(24, DB::table('product_questions')->where('status', 'published')->whereNotNull('answer')->count());
        $this->seed(DemoProductPageSeeder::class);
        $this->assertSame(24, DB::table('product_questions')->count(), 'DemoProductPageSeeder adds questions only to stores without any.');
        $avocado = $this->getJson('http://vegan.shop.localhost/api/v1/store/products/avocado')->assertOk()->json('data');
        $this->assertSame(2, $avocado['questions_count']);
        $this->assertSame('রাশেদ ক.', collect($this->getJson('http://vegan.shop.localhost/api/v1/store/products/avocado/questions')->assertOk()->json('data'))->firstWhere('question', 'ঢাকার বাইরে কি অ্যাভোকাডো পাঠান?')['name']);
        $together = $this->getJson('http://vegan.shop.localhost/api/v1/store/products/avocado/related')->assertOk()->json('data');
        $this->assertSame('automatic', $together['frequently_bought_source']);
        $this->assertSame(['oat-milk', 'plant-protein'], collect($together['frequently_bought'])->pluck('slug')->sort()->values()->all());
        $this->assertSame('automatic', $this->getJson('http://kids.shop.localhost/api/v1/store/products/cotton-bodysuit/related')->json('data.frequently_bought_source'));

        // P2a: a Facebook campaign per store — the order page, its short link, visits and three attributed orders.
        $stores = count(DemoThemesSeeder::STORES);
        $this->assertSame($stores, DB::table('campaigns')->count());
        $this->assertSame(3 * $stores, DB::table('orders')->where('source', 'landing_page')->count());
        $this->assertSame(array_fill(0, $stores, 12), DB::table('short_links')->where('code', DemoLandingSeeder::CODE)->pluck('clicks')->map(fn ($c) => (int) $c)->all());
        $this->assertSame(12 * $stores, (int) DB::table('campaign_daily_stats')->sum('visits'));
        $page = $this->getJson('http://kids.shop.localhost/api/v1/store/builder/pages/'.DemoLandingSeeder::SLUG)->assertOk()->json('data');
        $this->assertNotEmpty(array_filter($page['data'], fn ($d) => isset($d['product'], $d['payment_methods'])), 'The order page shows its order form.');
        $this->get('http://kids.shop.localhost/go/'.DemoLandingSeeder::CODE, ['User-Agent' => 'Mozilla/5.0 Chrome/131'])->assertRedirect();
        $this->seed(DemoLandingSeeder::class);
        $this->assertSame($stores, DB::table('campaigns')->count(), 'DemoLandingSeeder skips stores that already have a campaign.');
        $this->assertSame(3 * $stores, DB::table('orders')->where('source', 'landing_page')->count());

        // P2b: Little Sprouts in social sandbox mode — Demo Page connected, three feeds on, two posts out and one scheduled.
        $sprouts = DB::table('storefront_domains')->where('host', 'kids.shop.localhost')->value('organization_id');
        $this->assertSame(['sandbox'], DB::table('social_settings')->pluck('mode')->all());
        $account = DB::table('social_accounts')->first();
        $this->assertSame([$sprouts, 'Demo Page', 'demo_shop', true], [$account->organization_id, $account->page_name, $account->instagram_username, (bool) $account->sandbox]);
        $this->assertSame(3, DB::table('product_feeds')->where('organization_id', $sprouts)->where('enabled', true)->where('item_count', '>', 0)->count());
        $this->assertSame(['published' => 2, 'scheduled' => 1], DB::table('social_posts')->selectRaw('status, count(*) as n')->groupBy('status')->orderBy('status')->pluck('n', 'status')->map(fn ($n) => (int) $n)->all());
        $this->assertSame(0, DB::table('social_post_results')->where('status', '!=', 'published')->whereIn('post_id', DB::table('social_posts')->where('status', 'published')->pluck('id'))->count());
        $this->seed(DemoSocialSeeder::class);
        $this->assertSame(3, DB::table('social_posts')->count(), 'DemoSocialSeeder skips a store that already has social settings.');

        // The gallery lists the ten stores in configured order.
        config(['storefront.demo_gallery' => true]);
        $demos = $this->getJson('http://platform.test/api/v1/demo-stores')->assertOk()->json('data');
        $this->assertSame(array_map(fn (string $key) => "{$key}.shop.localhost", DemoThemesSeeder::STORES), array_column($demos, 'host'));
        $this->assertSame(['Green Basket', 'Mati & Co.', 'Classic Shop', 'Little Sprouts', 'Loom & Lane', 'Circuit Bazar', 'Bazar Fresh', 'Blush & Bloom', 'Kath & Home', 'Port & Pixel'], array_column($demos, 'name'));
        $this->assertSame(DemoThemesSeeder::STORES, array_column($demos, 'preset'));
        $this->assertSame(['primary' => '#ffb020', 'accent' => '#7a5cc8', 'canvas' => '#f3f7fa'], $demos[3]['colors']);
        $this->assertSame(20, $demos[3]['product_count']);
        $this->assertSame(['Baby girls', 'Baby boys', 'Toys', 'Nursery', 'Feeding & bath', 'Shoes'], $demos[3]['category_names']);
        $this->assertStringContainsString('/storage/media/', (string) $demos[3]['image_url']);
        $vegan = $demos[0];
        $this->assertSame(['host', 'name', 'preset', 'tagline', 'colors', 'heading_font', 'image_url', 'product_count', 'category_names'], array_keys($vegan));
        $this->assertSame('free delivery over ৳1,500 · 100 % plant-based · order by phone 01700-000000', $vegan['tagline']);
        $this->assertSame(['primary' => '#f6c445', 'accent' => '#2e7d32', 'canvas' => '#fbf8ef'], $vegan['colors']);
        $this->assertSame('baloo', $vegan['heading_font']);
        $this->assertSame(19, $vegan['product_count']);
        $this->assertSame(['Fresh produce', 'Vegan pantry', 'Drinks', 'Natural beauty', 'Fitness & nutrition', 'Eco accessories'], $vegan['category_names']);
        $this->assertStringContainsString('/storage/media/', (string) $vegan['image_url']);
        $this->assertSame('playfair', $demos[1]['heading_font']);
        $this->assertCount(5, $demos[2]['category_names']);

        $this->checkoutOnTheVeganStore();
        $this->littleSprouts();
        $this->b11Stores($demos);
    }

    /**
     * B11: the five new demo looks — ten photos each (≤ 200 KB, credited, reused by banners,
     * category tiles and blog covers), Bangla names, menus, banners and section titles, a size
     * guide on the fashion store and the coupon at its threshold.
     *
     * @param  list<array<string, mixed>>  $demos  the gallery
     */
    private function b11Stores(array $demos): void
    {
        $manifest = json_decode((string) file_get_contents(DemoThemesSeeder::path('images/manifest.json')), true);
        foreach (['fashion', 'electronics', 'grocery', 'beauty', 'furniture', 'computers'] as $key) {
            // The computers look has drawings made for this project instead of photos.
            $licence = $key === 'computers' ? 'Original artwork' : 'Unsplash License';
            $data = require DemoThemesSeeder::path("{$key}.php");
            $host = $data['host'];
            $this->assertSame("owner@{$key}.test", $data['owner']['email']);

            // Ten photos, each credited and small; every one is used, banners only reuse them.
            $files = array_map(fn (string $f) => basename($f, '.jpg'), glob(DemoThemesSeeder::path("images/{$key}/*.jpg")));
            $this->assertCount(10, $files, $key);
            foreach ($files as $file) {
                $this->assertLessThanOrEqual(200 * 1024, filesize(DemoThemesSeeder::path("images/{$key}/{$file}.jpg")), "{$key}/{$file}");
                $this->assertSame($licence, $manifest["{$key}/{$file}.jpg"]['licence'] ?? null, "{$key}/{$file} is credited");
                $this->assertArrayHasKey($file, $data['products'], "{$key}/{$file} is a product photo");
            }
            foreach ($data['banners'] as $banner) {
                $this->assertContains($banner['image'], $files, $key);
            }
            foreach ($data['categories'] as [, $image]) {
                $this->assertContains($image, $files, $key);
            }
            $this->assertGreaterThanOrEqual(12, count($data['products']), $key);
            $this->assertSame(10, DB::table('product_images')->where('organization_id', $this->organizationId($host))->count(), "{$key}: one photo per pictured product");

            // Bangla: on in the store, product and category names, menu labels, banners and sections.
            $bootstrap = $this->getJson("http://{$host}/api/v1/store/bootstrap?lang=bn")->assertOk()->json('data');
            $this->assertSame($key, $bootstrap['theme']['preset']);
            $slug = array_key_last($data['products']);
            $this->assertSame($data['products'][$slug]['bn'][0], $this->getJson("http://{$host}/api/v1/store/products/{$slug}?lang=bn")->assertOk()->json('data.name'), $key);
            $sections = $this->getJson("http://{$host}/api/v1/store/homepage?lang=bn")->assertOk()->json('data.sections');
            $this->assertSame(array_column($data['sections'], 'type'), array_column($sections, 'type'), $key);
            $strip = collect($sections)->firstWhere('type', 'category_strip');
            $this->assertSame($data['sections'][array_search('category_strip', array_column($data['sections'], 'type'), true)]['bn']['title'], $strip['title'], $key);
            $hero = collect($sections)->firstWhere('type', 'hero_slider');
            $this->assertSame($data['banners']['banner-hero-1']['bn']['title'], $hero['banners'][0]['title'], $key);
            $labels = DB::table('menu_items')->where('organization_id', $this->organizationId($host))->whereNotNull('translations')->count();
            $this->assertSame(count($data['categories']) + 2 + 5, $labels, "{$key}: every menu label has Bangla");

            $demo = collect($demos)->firstWhere('host', $host);
            $this->assertSame($data['name'], $demo['name']);
            $this->assertSame(count($data['products']), $demo['product_count']);
            $this->assertSame(array_column($data['categories'], 0), $demo['category_names']);
            $this->assertStringContainsString('/storage/media/', (string) $demo['image_url']);
        }

        // Loom & Lane: the clothing size guide in Bangla.
        $this->assertSame('পোশাকের মাপের গাইড', $this->getJson('http://fashion.shop.localhost/api/v1/store/products/linen-shirt?lang=bn')->json('data.size_guide.title'));
    }

    private function organizationId(string $host): string
    {
        return (string) DB::table('storefront_domains')->where('host', $host)->value('organization_id');
    }

    /**
     * K1: Little Sprouts — the kids preset with arched cards, the homepage in the reference order
     * (split promo grid of four, deal of the week, the girls / kids / boys trio), the newsletter
     * photo, eight verified reviews, SPROUT10 and a four-product countdown sale on products that
     * are not on sale already.
     */
    private function littleSprouts(): void
    {
        $data = require DemoThemesSeeder::path('kids.php');
        $org = Organization::query()->where('name', 'Little Sprouts')->firstOrFail();
        $this->assertSame('kids.shop.localhost', $data['host']);

        $bootstrap = $this->getJson('http://kids.shop.localhost/api/v1/store/bootstrap')->assertOk()->json('data');
        $this->assertSame(['kids', 'arched', 'commerce', '#7a5cc8'], [
            $bootstrap['theme']['preset'], $bootstrap['theme']['layout']['card_style'], $bootstrap['theme']['layout']['header_style'], $bootstrap['theme']['colors']['accent'],
        ]);

        $sections = $this->getJson('http://kids.shop.localhost/api/v1/store/homepage')->assertOk()->json('data.sections');
        $this->assertSame(['hero_slider', 'banner_grid', 'product_tabs', 'hot_deals', 'product_grid', 'newsletter', 'category_strip', 'product_carousel', 'testimonials', 'banner_grid', 'features_strip'], array_column($sections, 'type'));
        $this->assertSame('3-col-split', $sections[1]['config']['layout']);
        $this->assertCount(4, $sections[1]['banners']);
        $this->assertSame('Deal of the week', $sections[3]['title']);
        $this->assertCount(3, $sections[9]['banners']);
        $this->assertNotNull($sections[5]['config']['image']);

        // Eight approved reviews from verified orders.
        $this->assertSame(8, DB::table('reviews')->where('organization_id', $org->id)->where('status', 'approved')->count());
        // SPROUT10: 10 % off over ৳1,500.
        $coupon = DB::table('promotions')->where('organization_id', $org->id)->where('trigger', 'coupon')->first();
        $this->assertSame(['10.00', '1500.00'], [bcadd((string) $coupon->value, '0', 2), bcadd((string) $coupon->min_subtotal, '0', 2)]);
        // The countdown sale's products are not on sale already.
        foreach ($data['flash_sale']['products'] as $slug) {
            $this->assertArrayNotHasKey('sale', $data['products'][$slug], $slug);
        }
        // The best sellers come from the counter sale.
        $this->assertSame(1, DB::table('sales')->where('organization_id', $org->id)->count());
    }

    public function test_it_refuses_to_run_in_production(): void
    {
        $this->app->detectEnvironment(fn () => 'production');

        try {
            (new DemoThemesSeeder)->setContainer($this->app)->__invoke();
            $this->fail('The seeder ran in production.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('production', $e->getMessage());
        }
        $this->assertSame(0, Organization::query()->count());
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function assertStore(string $key, array $data): void
    {
        $org = Organization::query()->where('name', $data['name'])->firstOrFail();
        $count = fn (string $table, array $where = []) => DB::table($table)->where('organization_id', $org->id)->where($where)->count();

        $variants = 0;
        foreach ($data['products'] as $product) {
            $variants += empty($product['variants']) ? 1 : count(reset($product['variants']));
        }
        $this->assertSame(count($data['products']), $count('products'), $key);
        $this->assertSame($variants, $count('product_variants'), $key);
        $this->assertSame(count($data['products']), $count('product_listings', ['is_published' => true]), $key);
        $this->assertSame(count($data['categories']), $count('categories'), $key);
        $this->assertGreaterThanOrEqual(5, $count('product_listings', ['is_featured' => true]), $key);
        $this->assertSame(1, $count('storefront_domains', ['host' => $data['host']]), $key);

        // Opening stock through the ledger: every variant but the out-of-stock product's.
        $levels = StockLevel::query()->withoutGlobalScopes()->where('organization_id', $org->id)->pluck('quantity', 'variant_id');
        foreach (ProductVariant::query()->withoutGlobalScopes()->where('organization_id', $org->id)->get() as $variant) {
            $out = str_starts_with($variant->sku, strtoupper($data['sku'].'-'.$data['out_of_stock']));
            $quantity = (float) ($levels[$variant->id] ?? 0);
            $out ? $this->assertSame(0.0, $quantity, $variant->sku) : $this->assertGreaterThan(0, $quantity, $variant->sku);
        }
        $this->assertSame(1, $count('stock_adjustments'), $key);

        // Sale prices: selling price = sale price, compare-at = regular price.
        $saleVariants = DB::table('variant_listings')->where('organization_id', $org->id)->whereNotNull('compare_at_price')->count();
        $this->assertGreaterThan(0, $saleVariants, $key);

        $this->assertSame([$data['coupon']['code']], DB::table('coupons')->join('promotions', 'promotions.id', '=', 'coupons.promotion_id')
            ->where('promotions.organization_id', $org->id)->pluck('coupons.code')->all());
        $flash = DB::table('promotions')->where('organization_id', $org->id)->where('show_countdown', true)->where('trigger', 'automatic')->first();
        $this->assertNotNull($flash, $key);
        $this->assertSame(count($data['flash_sale']['products']), DB::table('promotion_targets')->where('promotion_id', $flash->id)->count());

        $this->assertSame(array_column($data['sections'], 'type'), DB::table('homepage_sections')->where('organization_id', $org->id)->where('placement', 'home')->orderBy('sort_order')->pluck('type')->all());
        $this->assertSame(['footer_1', 'main'], DB::table('menus')->where('organization_id', $org->id)->orderBy('location')->pluck('location')->all());
        $this->assertSame(5, $count('cms_pages'), $key);
        $this->assertSame(4, $count('faq_items'), $key);
        $this->assertSame(3, $count('blog_posts'), $key);
        $reviews = DB::table('reviews')->where('organization_id', $org->id)->where('status', 'approved')->count();
        $this->assertGreaterThanOrEqual(6, $reviews, $key);
        $this->assertLessThanOrEqual(10, $reviews, $key);

        // The store answers on its host with its name and preset, and shows every section.
        $bootstrap = $this->getJson("http://{$data['host']}/api/v1/store/bootstrap")->assertOk()->json('data');
        $this->assertSame([$data['name'], $data['preset'], false], [$bootstrap['store']['name'], $bootstrap['theme']['preset'], $bootstrap['preview']]);
        $this->assertTrue($bootstrap['theme']['announcement'] !== null);
        $this->assertSame($data['theme']['footer']['contact']['email'], $bootstrap['theme']['footer']['contact']['email']);
        $sections = $this->getJson("http://{$data['host']}/api/v1/store/homepage")->assertOk()->json('data.sections');
        $this->assertSame(array_column($data['sections'], 'type'), array_column($sections, 'type'), "{$key}: a homepage section is empty");
    }

    /**
     * A guest buys the plant protein (sale price 2100) with GREEN10 and cash on delivery.
     */
    private function checkoutOnTheVeganStore(): void
    {
        $host = 'vegan.shop.localhost';
        $org = Organization::query()->where('name', 'Green Basket')->firstOrFail();
        $variant = ProductVariant::query()->withoutGlobalScopes()->where('sku', 'GB-PLANT-PROTEIN-CHOCOLATE')->firstOrFail();
        $stock = fn () => (float) StockLevel::query()->withoutGlobalScopes()->where('variant_id', $variant->id)->sum('quantity');
        $before = $stock();
        $this->assertSame('2100.00', (string) $variant->selling_price);

        $url = fn (string $path) => "http://{$host}/api/v1/store/{$path}";
        $this->browse('POST', $url('cart/items'), ['variant_id' => $variant->id, 'quantity' => 1])->assertOk();
        $this->browse('POST', $url('cart/coupon'), ['code' => 'green10'])->assertOk();

        $dhaka = DB::table('geo_districts')->where('name_en', 'Dhaka')->first();
        $method = DB::table('shipping_methods')->where('organization_id', $org->id)->where('name', 'Home delivery')->value('id');
        $address = [
            'recipient_name' => 'Rina Akter', 'phone' => '01712345678', 'division_id' => (int) $dhaka->division_id, 'district_id' => (int) $dhaka->id,
            'area' => 'Dhanmondi', 'address_line' => 'House 1, Road 2', 'postcode' => '1205',
        ];
        $preview = $this->browse('POST', $url('checkout/preview'), ['address' => $address, 'shipping_method_id' => $method, 'payment_method' => 'cod'])
            ->assertOk()->json('data');
        // 2100 − 10 % = 1890, over 1500: free delivery inside Dhaka.
        $this->assertSame(['2100.00', '210.00', '0.00', '1890.00'], [$preview['subtotal'], $preview['discount_total'], $preview['shipping_total'], $preview['total']]);

        $placed = $this->browse('POST', $url('checkout'), [
            'contact' => ['name' => 'Rina Akter', 'email' => 'rina@example.test', 'phone' => '01712345678'],
            'address' => $address,
            'shipping_method_id' => $method,
            'payment_method' => 'cod',
            'expected_total' => $preview['total'],
        ], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated()->json('data.order');

        $this->assertSame('1890.00', $placed['total']);
        $this->assertSame($org->id, DB::table('orders')->where('number', $placed['number'])->where('organization_id', $org->id)->value('organization_id'));
        $this->assertSame($before - 1, $stock());
    }

    /**
     * "Demo Mart" with catalogue, stock, checkout and promotions (a slice of DatabaseSeeder).
     */
    private function demoMart(): Organization
    {
        $result = app(ProvisionOrganization::class)(new ProvisionOrganizationData(
            organizationName: 'Demo Mart', adminName: 'Demo Owner', adminEmail: 'owner@demo.test', adminPassword: 'password',
            currency: 'BDT', timezone: 'Asia/Dhaka', branchName: 'Dhaka Main',
        ));
        $ids = ['organizationId' => $result['organization']->id];
        $seeder = (new DatabaseSeeder)->setContainer($this->app);
        $seeder->callWith(DemoCatalogSeeder::class, $ids);
        $seeder->callWith(DemoStockSeeder::class, $ids + ['adminId' => $result['admin']->id]);
        $seeder->callWith(DemoCheckoutSeeder::class, $ids);
        $seeder->callWith(DemoPromotionsSeeder::class, $ids);

        return $result['organization'];
    }

    /**
     * @return array<string, int>
     */
    private function tenantCounts(string $organizationId): array
    {
        return array_combine(self::TENANT_TABLES, array_map(fn (string $t) => DB::table($t)->where('organization_id', $organizationId)->count(), self::TENANT_TABLES));
    }

    /**
     * @return array<string, int>
     */
    private function totals(): array
    {
        $tables = ['organizations', 'users', ...self::TENANT_TABLES, 'reviews', 'product_images'];

        return array_combine($tables, array_map(fn (string $t) => DB::table($t)->count(), $tables));
    }
}
