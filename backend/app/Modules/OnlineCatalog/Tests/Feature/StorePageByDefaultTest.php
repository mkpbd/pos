<?php

namespace App\Modules\OnlineCatalog\Tests\Feature;

use App\Modules\Catalog\Infrastructure\Models\Category;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * WEB1: every product and category is on the online store by default — new ones from the moment
 * they are created, existing ones through the backfill migration — so a category put in a menu
 * opens with all of its products. Drafts, unpublished products and hidden categories stay hidden.
 */
class StorePageByDefaultTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const BACKFILL = 'app/Modules/OnlineCatalog/Infrastructure/Database/Migrations/2027_01_22_100000_give_existing_records_a_store_page.php';

    private const BRAND_BACKFILL = 'app/Modules/OnlineCatalog/Infrastructure/Database/Migrations/2027_01_22_100100_give_existing_brands_a_store_page.php';

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
    }

    public function test_a_new_category_and_its_new_products_are_on_the_store_and_in_a_menu(): void
    {
        $t = $this->openStore('Berry Kids', 'berry.test');
        $category = $this->postJson('/api/v1/categories', ['name' => 'Baby Boy'])->assertCreated()->json('data.id');
        $sandal = $this->makeProduct($t['unit']->id, 'Summer Sandal', [['SANDAL', '1500.00']], ['category_id' => $category])['id'];
        $cap = $this->makeProduct($t['unit']->id, 'Red Cap', [['CAP', '500.00']], ['category_id' => $category])['id'];

        // The admin sees both on the store, with their addresses.
        $this->getJson("/api/v1/online-catalog/products/{$sandal}")->assertOk()->assertJsonPath('data.listing.is_published', true);
        $targets = collect($this->getJson('/api/v1/storefront/link-targets')->assertOk()->json('data.categories'))->keyBy('id');
        $this->assertSame('/category/baby-boy', $targets[$category]['url']);

        // A menu item for the category is kept and opens a page with both products.
        $menu = $this->postJson('/api/v1/storefront/menus', ['name' => 'Main', 'location' => 'main'])->assertCreated()->json('data.id');
        $this->putJson("/api/v1/storefront/menus/{$menu}/items", ['items' => [['label' => 'Baby Boy', 'type' => 'category', 'target_id' => $category]]])->assertOk();

        $this->asVisitor();
        $items = $this->getJson('http://berry.test/api/v1/store/bootstrap')->assertOk()->json('data.menus.main.items');
        $this->assertSame([['Baby Boy', '/category/baby-boy']], array_map(fn (array $i) => [$i['label'], $i['url']], $items));
        $page = $this->getJson('http://berry.test/api/v1/store/products?category=baby-boy')->assertOk()->json('data');
        $this->assertEqualsCanonicalizing(['Summer Sandal', 'Red Cap'], array_column($page, 'name'));
        $this->assertNotNull($cap);
    }

    public function test_hiding_still_works_and_is_kept(): void
    {
        $t = $this->openStore('Berry Kids', 'berry.test');
        $category = $this->postJson('/api/v1/categories', ['name' => 'Shoes'])->assertCreated()->json('data.id');
        $draft = $this->makeProduct($t['unit']->id, 'Draft Boot', [['BOOT', '900.00']], ['category_id' => $category])['id'];
        $this->makeProduct($t['unit']->id, 'Sneaker', [['SNEAK', '1200.00']], ['category_id' => $category]);

        $this->publish($draft, ['is_published' => false]);
        // Changing the product later does not put it back.
        $this->postJson('/api/v1/products/bulk', ['product_ids' => [$draft], 'changes' => ['is_active' => true]])->assertOk();

        $this->asVisitor();
        $this->assertSame(['Sneaker'], array_column($this->getJson('http://berry.test/api/v1/store/products?category=shoes')->assertOk()->json('data'), 'name'));

        $this->actingAsUser($t['admin']);
        $this->listCategory($category, ['is_visible' => false]);
        $this->asVisitor();
        $this->getJson('http://berry.test/api/v1/store/products?category=shoes')->assertNotFound();
    }

    public function test_the_backfill_puts_existing_records_on_the_store_and_leaves_set_up_ones_alone(): void
    {
        $t = $this->openStore('Berry Kids', 'berry.test');
        $org = $t['organization'];
        $category = $this->postJson('/api/v1/categories', ['name' => 'Household'])->assertCreated()->json('data.id');
        $hidden = $this->postJson('/api/v1/categories', ['name' => 'Hidden'])->assertCreated()->json('data.id');
        $this->listCategory($hidden, ['is_visible' => false]);
        $mop = $this->makeProduct($t['unit']->id, 'Mop', [['MOP', '300.00']], ['category_id' => $category])['id'];
        $broom = $this->makeProduct($t['unit']->id, 'Broom', [['BROOM', '200.00']], ['category_id' => $category])['id'];
        $this->publish($broom, ['is_published' => false]);
        // Records from before WEB1: no listing at all (a Bangla name is transliterated).
        $old = $this->inTenant($org, fn () => Category::query()->create(['name' => 'বাসন'])->id);
        DB::table('category_listings')->whereIn('category_id', [$category, $old])->delete();
        DB::table('product_listings')->where('product_id', $mop)->delete();

        (require base_path(self::BACKFILL))->up();
        (require base_path(self::BACKFILL))->up();

        $categories = DB::table('category_listings')->where('organization_id', $org->id)->pluck('is_visible', 'category_id');
        $this->assertTrue((bool) $categories[$category]);
        $this->assertTrue((bool) $categories[$old]);
        $this->assertFalse((bool) $categories[$hidden]);
        $this->assertSame('basn', DB::table('category_listings')->where('category_id', $old)->value('slug'));
        $this->assertSame(1, DB::table('product_listings')->where('product_id', $mop)->count());

        $this->asVisitor();
        $this->assertSame(['Mop'], array_column($this->getJson('http://berry.test/api/v1/store/products?category=household')->assertOk()->json('data'), 'name'));
    }

    public function test_a_new_brand_is_on_the_store_with_its_products_and_can_still_be_hidden(): void
    {
        $t = $this->openStore('Berry Kids', 'berry.test');
        $brand = $this->postJson('/api/v1/brands', ['name' => 'Little Feet'])->assertCreated()->json('data.id');
        $this->makeProduct($t['unit']->id, 'Soft Shoe', [['SOFT', '800.00']], ['brand_id' => $brand]);

        $targets = collect($this->getJson('/api/v1/storefront/link-targets')->assertOk()->json('data.brands'))->keyBy('id');
        $this->assertSame('/brand/little-feet', $targets[$brand]['url']);
        // Renaming the brand later keeps its page as it is.
        $this->patchJson("/api/v1/brands/{$brand}", ['name' => 'Little Feet BD'])->assertOk();
        $this->assertSame(1, DB::table('brand_listings')->where('brand_id', $brand)->count());

        $this->asVisitor();
        $this->getJson('http://berry.test/api/v1/store/brands/little-feet')->assertOk();
        $this->assertSame(['Soft Shoe'], array_column($this->getJson('http://berry.test/api/v1/store/products?brand=little-feet')->assertOk()->json('data'), 'name'));

        $this->actingAsUser($t['admin']);
        $this->listBrand($brand, ['is_visible' => false]);
        $this->asVisitor();
        $this->getJson('http://berry.test/api/v1/store/brands/little-feet')->assertNotFound();
    }

    public function test_the_brand_backfill_fills_only_what_is_missing(): void
    {
        $t = $this->openStore('Berry Kids', 'berry.test');
        $old = $this->postJson('/api/v1/brands', ['name' => 'Pran'])->assertCreated()->json('data.id');
        $hidden = $this->postJson('/api/v1/brands', ['name' => 'Acme'])->assertCreated()->json('data.id');
        $this->listBrand($hidden, ['is_visible' => false]);
        DB::table('brand_listings')->where('brand_id', $old)->delete();

        (require base_path(self::BRAND_BACKFILL))->up();
        (require base_path(self::BRAND_BACKFILL))->up();

        $brands = DB::table('brand_listings')->where('organization_id', $t['organization']->id)->get()->keyBy('brand_id');
        $this->assertCount(2, $brands);
        $this->assertTrue((bool) $brands[$old]->is_visible);
        $this->assertSame('pran', $brands[$old]->slug);
        $this->assertFalse((bool) $brands[$hidden]->is_visible);
    }
}
