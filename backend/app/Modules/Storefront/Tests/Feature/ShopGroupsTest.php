<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Application\Builder\HomepageImporter;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Date;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * SGP1: product groups above the full list of the shop page. They are homepage sections with
 * `placement` = shop: automatic ones (most sold, newest, on sale, featured), a category, or
 * hand-picked products.
 */
class ShopGroupsTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const SECTIONS = '/api/v1/storefront/homepage-sections';

    private const STORE = 'http://berry.test/api/v1/store';

    private const MIGRATION = 'app/Modules/Storefront/Infrastructure/Database/Migrations/2027_02_08_100000_add_placement_to_homepage_sections.php';

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
    }

    /**
     * Berry Kids with Juice (oldest) and Cola in Drinks and Chips (newest) in Snacks; its admin
     * stays signed in.
     *
     * @return array{0: array<string, mixed>, 1: array<string, string>}
     */
    private function shop(): array
    {
        $t = $this->openStore('Berry Kids', 'berry.test');
        $drinks = $this->category($t['organization'], 'Drinks');
        $snacks = $this->category($t['organization'], 'Snacks');
        $this->listCategory($drinks);
        $this->listCategory($snacks);

        $juice = $this->makeProduct($t['unit']->id, 'Juice', [['JUICE', '50.00']], ['category_id' => $drinks])['id'];
        $cola = $this->makeProduct($t['unit']->id, 'Cola', [['COLA', '40.00']], ['category_id' => $drinks])['id'];
        $chips = $this->makeProduct($t['unit']->id, 'Chips', [['CHIPS', '20.00']], ['category_id' => $snacks])['id'];
        $this->publish($juice, ['published_at' => now()->subDays(3)->toIso8601String()]);
        $this->publish($cola, ['published_at' => now()->subDays(2)->toIso8601String()]);
        $this->publish($chips, ['published_at' => now()->subDay()->toIso8601String()]);

        return [$t, compact('drinks', 'snacks', 'juice', 'cola', 'chips')];
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function group(array $payload): string
    {
        return $this->postJson(self::SECTIONS, $payload + ['placement' => 'shop', 'type' => 'product_carousel'])->assertCreated()->json('data.id');
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function adminGroups(): array
    {
        return $this->getJson(self::SECTIONS.'?placement=shop')->assertOk()->json('data');
    }

    private function removeStandardGroups(): void
    {
        foreach ($this->adminGroups() as $group) {
            $this->deleteJson(self::SECTIONS.'/'.$group['id'])->assertNoContent();
        }
    }

    /**
     * What a visitor sees, as title => product names.
     *
     * @return array<string, list<string>>
     */
    private function seen(string $query = ''): array
    {
        $this->asVisitor();
        $groups = $this->getJson(self::STORE.'/shop-groups'.$query)->assertOk()->json('data.groups');

        return array_combine(array_column($groups, 'title'), array_map(fn (array $g) => array_column($g['products'], 'name'), $groups));
    }

    /**
     * @param  array<string, string>  $units  product id => units sold in the last 30 days
     */
    private function sold(array $t, array $units): void
    {
        foreach ($units as $product => $quantity) {
            DB::table('product_stats')->updateOrInsert(['product_id' => $product], [
                'organization_id' => $t['organization']->id, 'units_sold_30d' => $quantity, 'units_sold_total' => $quantity, 'refreshed_at' => now(),
            ]);
        }
        app(StorefrontContentVersion::class)->bump($t['organization']->id); // like ProductStatsProjection
    }

    public function test_a_new_store_starts_with_popular_products_and_new_arrivals(): void
    {
        [$t, $ids] = $this->shop();

        $groups = $this->adminGroups();
        $this->assertSame([['Popular products', 'best_sellers', 'shop', 'live'], ['New arrivals', 'new_arrivals', 'shop', 'live']],
            array_map(fn (array $g) => [$g['title'], $g['config']['source'], $g['placement'], $g['state']], $groups));
        $this->assertSame([], $this->getJson(self::SECTIONS)->assertOk()->json('data'), 'The homepage stays as it was.');

        // Nothing is sold yet: "Popular products" is left out instead of standing empty.
        $this->assertSame(['New arrivals' => ['Chips', 'Cola', 'Juice']], $this->seen());

        $this->sold($t, [$ids['cola'] => '9', $ids['juice'] => '4']);
        $this->assertSame(['Popular products' => ['Cola', 'Juice'], 'New arrivals' => ['Chips', 'Cola', 'Juice']], $this->seen());
        $this->getJson(self::STORE.'/shop-groups')
            ->assertJsonPath('data.groups.0.view_all_url', '/shop?sort=popularity')
            ->assertJsonPath('data.groups.1.view_all_url', '/shop?sort=latest')
            ->assertJsonPath('data.groups.0.products.0.slug', 'cola');
        $this->getJson(self::STORE.'/bootstrap')->assertOk()->assertJsonPath('data.shop_groups', 2);
        $this->assertSame([], $this->getJson(self::STORE.'/homepage')->assertOk()->json('data.sections'));

        // Removed on purpose: saving the settings again does not bring them back.
        $this->actingAsUser($t['admin']);
        $this->removeStandardGroups();
        $this->patchJson('/api/v1/storefront/settings', ['site_name' => 'Berry'])->assertOk();
        $this->assertSame([], $this->adminGroups());
        $this->assertSame([], $this->seen());
        $this->getJson(self::STORE.'/bootstrap')->assertJsonPath('data.shop_groups', 0);
    }

    public function test_the_migration_gives_existing_stores_the_two_groups_and_can_be_undone(): void
    {
        $t = $this->openStore('Berry Kids', 'berry.test');
        $bare = $this->provisionTenant('No Store Yet');
        $this->actingAsUser($t['admin']);
        $home = $this->postJson(self::SECTIONS, ['type' => 'newsletter'])->assertCreated()->json('data.id');
        $migration = require base_path(self::MIGRATION);

        $migration->down();
        $this->assertSame([false, false], DB::table('homepage_sections')->where('type', 'product_carousel')->pluck('is_enabled')->all(), 'Kept, but not shown on the homepage.');
        DB::table('homepage_sections')->where('type', 'product_carousel')->delete(); // a store from before SGP1

        $migration->up();
        $rows = DB::table('homepage_sections')->orderBy('placement')->orderBy('sort_order')->get();
        $this->assertSame([['home', null], ['shop', 'Popular products'], ['shop', 'New arrivals']], $rows->map(fn ($r) => [$r->placement, $r->title])->all());
        $this->assertSame($home, $rows[0]->id);
        $this->assertSame(0, DB::table('homepage_sections')->where('organization_id', $bare['organization']->id)->count());

        // The rows are what the admin would have made.
        $made = $this->adminGroups();
        $this->assertSame(['best_sellers', 'new_arrivals'], array_column(array_column($made, 'config'), 'source'));
        $this->assertSame('জনপ্রিয় পণ্য', $made[0]['translations']['bn']['title']);
        $this->patchJson(self::SECTIONS.'/'.$made[0]['id'], ['title' => 'Best of Berry'])->assertOk()->assertJsonPath('data.title', 'Best of Berry');
    }

    public function test_own_groups_from_a_category_and_from_hand_picked_products(): void
    {
        [$t, $ids] = $this->shop();
        $this->removeStandardGroups();
        foreach (['Bun', 'Cake'] as $days => $name) {
            $ids[$name] = $this->makeProduct($t['unit']->id, $name, [[strtoupper($name), '10.00']])['id'];
            $this->publish($ids[$name], ['published_at' => now()->subDays(10 + $days)->toIso8601String()]);
        }

        $drinks = $this->group(['title' => 'Cold drinks', 'subtitle' => 'Straight from the fridge', 'config' => ['source' => 'category', 'category_id' => $ids['drinks']]]);
        $picked = $this->group(['title' => 'Our picks', 'config' => ['source' => 'manual', 'limit' => 4], 'item_ids' => [$ids['juice'], $ids['chips'], $ids['Cake'], $ids['cola'], $ids['Bun']]]);
        $this->group(['title' => 'On sale', 'config' => ['source' => 'on_sale']]);
        $this->group(['title' => 'With a page', 'config' => ['source' => 'new_arrivals', 'limit' => 4, 'view_all_url' => '/p/new']]);

        $this->assertSame([
            'Cold drinks' => ['Cola', 'Juice'],
            'Our picks' => ['Juice', 'Chips', 'Cake', 'Cola', 'Bun'], // every pick, in the given order
            'With a page' => ['Chips', 'Cola', 'Juice', 'Bun'],
        ], $this->seen());
        $groups = collect($this->getJson(self::STORE.'/shop-groups')->json('data.groups'))->keyBy('title');
        $this->assertSame(['/category/drinks', null, '/p/new'], [$groups['Cold drinks']['view_all_url'], $groups['Our picks']['view_all_url'], $groups['With a page']['view_all_url']]);
        $this->assertSame('Straight from the fridge', $groups['Cold drinks']['subtitle']);
        $this->assertSame(['id', 'title', 'subtitle', 'view_all_url', 'products'], array_keys($groups['Our picks']));

        // A category hidden in the store has no page to link to; its products are still published.
        $this->actingAsUser($t['admin']);
        $this->listCategory($ids['drinks'], ['is_visible' => false]);
        $this->assertSame(['Cola', 'Juice'], $this->seen()['Cold drinks']);
        $this->getJson(self::STORE.'/shop-groups')->assertJsonPath('data.groups.0.title', 'Cold drinks')->assertJsonPath('data.groups.0.view_all_url', null);

        // Edited, switched off, removed.
        $this->actingAsUser($t['admin']);
        $this->patchJson(self::SECTIONS."/{$picked}", ['item_ids' => [$ids['chips']], 'config' => ['source' => 'manual']])->assertOk();
        $this->deleteJson(self::SECTIONS."/{$drinks}")->assertNoContent();
        $this->assertSame(['Our picks' => ['Chips'], 'With a page' => ['Chips', 'Cola', 'Juice', 'Bun']], $this->seen());
        $this->actingAsUser($t['admin']);
        $this->patchJson(self::SECTIONS."/{$picked}", ['is_enabled' => false])->assertOk();
        $this->assertSame(['With a page'], array_keys($this->seen()));
    }

    public function test_a_group_follows_its_schedule_and_the_language(): void
    {
        [$t] = $this->shop();
        $this->removeStandardGroups();
        $this->patchJson('/api/v1/storefront/settings', ['bangla_enabled' => true])->assertOk();
        $this->group(['title' => 'Eid picks', 'translations' => ['bn' => ['title' => 'ঈদের বাছাই']], 'config' => ['source' => 'new_arrivals'],
            'starts_at' => now()->addHour()->toIso8601String(), 'ends_at' => now()->addHours(2)->toIso8601String()]);

        $this->assertSame([], $this->seen());
        $this->getJson(self::STORE.'/bootstrap')->assertJsonPath('data.shop_groups', 0);
        Date::setTestNow(now()->addMinutes(61));
        $this->assertSame(['Eid picks'], array_keys($this->seen()));
        $this->assertSame(['ঈদের বাছাই'], array_keys($this->seen('?lang=bn')));
        $this->getJson(self::STORE.'/bootstrap')->assertJsonPath('data.shop_groups', 1);
        Date::setTestNow(now()->addHours(2));
        $this->assertSame([], $this->seen());
    }

    public function test_group_rules(): void
    {
        $this->shop();

        $this->postJson(self::SECTIONS, ['placement' => 'shop', 'type' => 'product_carousel'])
            ->assertUnprocessable()->assertJsonValidationErrors('title', 'error.details');
        $this->postJson(self::SECTIONS, ['placement' => 'shop', 'type' => 'newsletter', 'title' => 'News'])
            ->assertUnprocessable()->assertJsonValidationErrors('type', 'error.details');
        $this->postJson(self::SECTIONS, ['placement' => 'cart', 'type' => 'product_carousel', 'title' => 'X'])
            ->assertUnprocessable()->assertJsonValidationErrors('placement', 'error.details');
        $this->getJson(self::SECTIONS.'?placement=cart')->assertUnprocessable();

        // A group keeps its page and its title.
        $id = $this->adminGroups()[0]['id'];
        $this->patchJson(self::SECTIONS."/{$id}", ['placement' => 'home'])->assertUnprocessable()->assertJsonValidationErrors('placement', 'error.details');
        $this->patchJson(self::SECTIONS."/{$id}", ['title' => null])->assertUnprocessable()->assertJsonValidationErrors('title', 'error.details');
        $this->patchJson(self::SECTIONS."/{$id}", ['subtitle' => 'This month'])->assertOk()->assertJsonPath('data.title', 'Popular products');

        // Ten groups at most; the homepage has its own room.
        foreach (range(3, 10) as $n) {
            $this->group(['title' => "Group {$n}"]);
        }
        $this->postJson(self::SECTIONS, ['placement' => 'shop', 'type' => 'product_carousel', 'title' => 'One more'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'LIMIT_REACHED')->assertJsonPath('error.message', 'The shop page can have at most 10 product groups.');
        $this->postJson(self::SECTIONS."/{$id}/duplicate")->assertUnprocessable()->assertJsonPath('error.code', 'LIMIT_REACHED');
        $this->postJson(self::SECTIONS, ['type' => 'product_carousel'])->assertCreated()->assertJsonPath('data.placement', 'home');
    }

    public function test_the_two_pages_are_ordered_apart(): void
    {
        [$t] = $this->shop();
        $home = [
            $this->postJson(self::SECTIONS, ['type' => 'newsletter', 'title' => 'News'])->json('data.id'),
            $this->postJson(self::SECTIONS, ['type' => 'product_carousel', 'title' => 'Home row'])->json('data.id'),
        ];
        [$popular, $new] = array_column($this->adminGroups(), 'id');

        // A copy lands after its original and moves nothing on the homepage.
        $copy = $this->postJson(self::SECTIONS."/{$popular}/duplicate")->assertCreated()
            ->assertJsonPath('data.placement', 'shop')->assertJsonPath('data.is_enabled', false)->json('data.id');
        $this->assertSame([$popular, $copy, $new], array_column($this->adminGroups(), 'id'));
        $this->assertSame($home, array_column($this->getJson(self::SECTIONS)->json('data'), 'id'));

        $this->putJson(self::SECTIONS.'/order', ['ids' => [$new, $copy, $popular]])->assertUnprocessable()->assertJsonPath('error.code', 'ORDER_MISMATCH');
        $this->putJson(self::SECTIONS.'/order', ['placement' => 'shop', 'ids' => $home])->assertUnprocessable()->assertJsonPath('error.code', 'ORDER_MISMATCH');
        $sorted = $this->putJson(self::SECTIONS.'/order', ['placement' => 'shop', 'ids' => [$new, $copy, $popular]])->assertOk()->json('data');
        $this->assertSame([$new, $copy, $popular], array_column($sorted, 'id'));
        $sorted = $this->putJson(self::SECTIONS.'/order', ['ids' => array_reverse($home)])->assertOk()->json('data');
        $this->assertSame(array_reverse($home), array_column($sorted, 'id'));
        $this->assertSame([$new, $copy, $popular], array_column($this->adminGroups(), 'id'));

        // A page-builder homepage is made from the homepage's own sections only.
        $document = $this->inTenant($t['organization'], fn () => app(HomepageImporter::class)->document());
        $this->assertCount(2, $document['sections']);
    }

    public function test_groups_belong_to_one_store_and_need_storefront_permissions(): void
    {
        [$t, $ids] = $this->shop();
        $mine = $this->adminGroups()[0]['id'];

        $this->openStore('Tiny Toes', 'tiny.test');
        $this->assertCount(2, $this->adminGroups());
        $this->assertNotContains($mine, array_column($this->adminGroups(), 'id'));
        $this->patchJson(self::SECTIONS."/{$mine}", ['title' => 'Taken'])->assertNotFound();
        $this->deleteJson(self::SECTIONS."/{$mine}")->assertNotFound();
        $this->putJson(self::SECTIONS.'/order', ['placement' => 'shop', 'ids' => [$mine]])->assertUnprocessable();
        $this->postJson(self::SECTIONS, ['placement' => 'shop', 'type' => 'product_carousel', 'title' => 'X', 'config' => ['source' => 'manual'], 'item_ids' => [$ids['juice']]])
            ->assertUnprocessable()->assertJsonPath('error.code', 'PRODUCT_NOT_FOUND');
        $this->asVisitor();
        $this->assertSame([], $this->getJson('http://tiny.test/api/v1/store/shop-groups')->assertOk()->json('data.groups'));
        $this->getJson('http://unknown.test/api/v1/store/shop-groups')->assertNotFound();

        $this->actingAsUser($this->createUserWithRole($t['organization'], SystemRole::Cashier));
        $this->getJson(self::SECTIONS.'?placement=shop')->assertForbidden();
        $this->postJson(self::SECTIONS, ['placement' => 'shop', 'type' => 'product_carousel', 'title' => 'X'])->assertForbidden();
        $this->actingAsUser($this->createUserWithRole($t['organization'], SystemRole::OnlineStoreManager));
        $this->group(['title' => 'Managed']);
    }
}
