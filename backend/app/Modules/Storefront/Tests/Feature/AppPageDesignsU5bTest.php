<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\AppPages;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * U5b: a window opened from a page (*New customer*) has a design of its own, beside the design of
 * the page. For the server it is a page like the others: its parts, what it needs, and the
 * permission of the page it is opened from.
 */
class AppPageDesignsU5bTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const DESIGNS = '/api/v1/app-designs';

    private const WINDOW = 'window.customers.customer';

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    private function start(string $page): string
    {
        return $this->postJson(self::DOCS, ['kind' => 'app', 'key' => 'app:'.$page, 'title' => $page, 'from' => 'starter'])->assertCreated()->json('data.id');
    }

    /** @return array<string, mixed> */
    private function content(string $id): array
    {
        return $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.content');
    }

    /** @param  array<string, mixed>  $content */
    private function save(string $id, array $content): TestResponse
    {
        $revision = $this->inTenant($this->t['organization'], fn () => BuilderDocument::query()->findOrFail($id)->draft_revision);

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => $content]);
    }

    /** @param  list<string>  $permissions */
    private function staff(array $permissions): User
    {
        $organization = $this->t['organization'];

        return $this->createUserWithRole($organization, $this->inTenant($organization, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Designer '.Str::random(4)]);
            $role->permissions()->sync($permissions);

            return $role;
        }));
    }

    public function test_a_window_has_a_design_of_its_own_beside_the_page_it_is_opened_from(): void
    {
        $window = AppPages::find(self::WINDOW);
        $this->assertSame(AppPages::find('customers.list')['route'], $window['route']);
        $this->assertSame(AppPages::find('customers.list')['permissions'], $window['permissions']);

        $id = $this->start(self::WINDOW);
        $content = $this->content($id);
        $elements = $content['sections'][0]['columns'][0]['elements'];
        // Its title, its form and its buttons, with no space of the design between them.
        $this->assertSame([self::WINDOW.':header', self::WINDOW.':form', self::WINDOW.':footer'], array_map(fn (array $e) => $e['props']['part'], $elements));
        $this->assertSame([null, null, null], array_map(fn (array $e) => $e['style']['base']['spacing']['margin']['bottom'] ?? null, $elements));
        $this->assertSame(array_column($window['parts']['form']['fields'], 'id'), array_column($elements[1]['props']['fields'], 'id'));

        // Another name for the phone, no BIN; the buttons the other way round.
        $fields = array_column($elements[1]['props']['fields'], null, 'id');
        $fields['phone'] = ['label' => 'Mobile number', 'help' => 'With the country code'] + $fields['phone'];
        $fields['tax_number'] = ['hidden' => true] + $fields['tax_number'];
        $content['sections'][0]['columns'][0]['elements'][1]['props']['fields'] = array_values($fields);
        $content['sections'][0]['columns'][0]['elements'][2]['props']['fields'] = array_reverse($elements[2]['props']['fields']);
        $saved = $this->save($id, $content)->assertOk()->json('data.content');
        $this->assertEquals($saved, $this->save($id, $saved)->assertOk()->json('data.content'));

        // The page behind it has its own design, or none.
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk()->assertJsonPath('data.published.number', 1);
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', [self::WINDOW => 1]);
        $this->getJson(self::DESIGNS.'/customers.list')->assertNotFound()->assertJsonPath('error.code', 'NO_APP_DESIGN');
        $page = $this->start('customers.list');
        $this->assertNotSame($id, $page);
        $this->postJson(self::DOCS."/{$page}/publish")->assertOk();
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', ['customers.list' => 1, self::WINDOW => 1]);

        // Who opens the window gets its design.
        $this->actingAsUser($this->staff(['customers.view']));
        $live = $this->getJson(self::DESIGNS.'/'.self::WINDOW)->assertOk()->json('data.sections.0.columns.0.elements');
        $form = array_column($live[1]['props']['fields'], null, 'id');
        $this->assertSame('Mobile number', $form['phone']['label']);
        $this->assertSame('With the country code', $form['phone']['help']);
        $this->assertTrue($form['tax_number']['hidden']);
        $this->assertSame(['submit', 'cancel'], array_column($live[2]['props']['fields'], 'id'));

        // Both are in the list of page designs, the window after its page.
        $this->actingAsUser($this->t['admin']);
        $listed = array_column($this->getJson(self::DESIGNS)->assertOk()->json('data'), 'document', 'page');
        $this->assertSame($id, $listed[self::WINDOW]['id']);
        $this->assertSame($page, $listed['customers.list']['id']);
        $ids = array_keys($listed);
        $this->assertSame(array_search('customers.list', $ids, true) + 1, array_search(self::WINDOW, $ids, true));
    }

    public function test_what_a_window_needs_stays(): void
    {
        $id = $this->start(self::WINDOW);
        $starter = $this->content($id);

        // Its input for the name and its button that saves cannot be left out.
        foreach ([[1, 'name'], [2, 'submit']] as [$part, $field]) {
            $content = $starter;
            $fields = &$content['sections'][0]['columns'][0]['elements'][$part]['props']['fields'];
            $fields = array_map(fn (array $entry) => $entry['id'] === $field ? ['hidden' => true] + $entry : $entry, $fields);
            unset($fields);
            $this->assertStringContainsString('cannot be hidden', $this->save($id, $content)->assertStatus(422)->json('error.details.errors.0.message'), $field);
        }

        // Nor one of its three parts.
        foreach ([0, 1, 2] as $part) {
            $content = $starter;
            array_splice($content['sections'][0]['columns'][0]['elements'], $part, 1);
            $this->save($id, $content)->assertOk();
            $this->postJson(self::DOCS."/{$id}/publish")->assertStatus(422)->assertJsonPath('error.code', 'APP_PART_MISSING');
        }

        // Cancel may go: the window still closes by its × and by Escape.
        $content = $starter;
        $buttons = &$content['sections'][0]['columns'][0]['elements'][2]['props']['fields'];
        $buttons = array_map(fn (array $entry) => $entry['id'] === 'cancel' ? ['hidden' => true] + $entry : $entry, $buttons);
        unset($buttons);
        $this->save($id, $content)->assertOk();
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
    }

    /** What the server asks for when the window's form is sent empty has an input the window needs. */
    public function test_what_a_window_has_to_send_cannot_be_left_out(): void
    {
        $forms = [
            self::WINDOW => 'customers',
            'window.customers.group' => 'customer-groups',
            'window.suppliers.supplier' => 'suppliers',
            'window.catalog.category' => 'categories',
            'window.catalog.brand' => 'brands',
            'window.catalog.unit' => 'units',
            'window.catalog.tax' => 'tax-rates',
            'window.catalog.attribute' => 'attributes',
        ];
        foreach ($forms as $window => $path) {
            $form = AppPages::find($window)['parts']['form'];
            $this->assertTrue($form['required'], $window);
            $needed = array_column(array_filter($form['fields'], fn (array $field) => $field['required']), 'id');
            $asked = array_keys($this->postJson("/api/v1/{$path}", [])->assertStatus(422)->json('error.details'));
            $this->assertNotSame([], $asked, $window);
            foreach ($asked as $name) {
                // An error of a line (`values.0.label`) is one of the input that holds the lines.
                $name = explode('.', (string) $name, 2)[0];
                $this->assertContains($name, $needed, "{$window}: \"{$name}\" can be left out");
            }
        }
    }

    /** The windows of suppliers, the catalog and reviews: each is designed and goes live as the pilot's two. */
    public function test_each_window_of_the_first_group_can_be_designed_and_goes_live(): void
    {
        $windows = [
            'window.suppliers.supplier' => ['/suppliers', 'suppliers.view'],
            'window.catalog.category' => ['/catalog', 'products.view'],
            'window.catalog.brand' => ['/catalog', 'products.view'],
            'window.catalog.unit' => ['/catalog', 'products.view'],
            'window.catalog.tax' => ['/catalog', 'products.view'],
            'window.catalog.attribute' => ['/catalog', 'products.view'],
            'window.reviews.reject' => ['/reviews', 'reviews.view'],
        ];
        $live = [];
        foreach ($windows as $window => [$route, $permission]) {
            $definition = AppPages::find($window);
            $this->assertNotNull($definition, $window);
            $this->assertSame($route, $definition['route'], $window);
            $this->assertSame([[$permission]], $definition['permissions'], $window);

            $id = $this->start($window);
            $elements = $this->content($id)['sections'][0]['columns'][0]['elements'];
            $this->assertSame([$window.':header', $window.':form', $window.':footer'], array_map(fn (array $e) => $e['props']['part'], $elements), $window);
            $this->assertSame(array_column($definition['parts']['form']['fields'], 'id'), array_column($elements[1]['props']['fields'], 'id'), $window);

            $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
            $live[$window] = 1;
            $this->assertEquals($live, $this->getJson('/api/v1/auth/me')->assertOk()->json('data.app_designs'), $window);

            // Who opens the page it is on gets the design.
            $this->actingAsUser($this->staff([$permission]));
            $this->getJson(self::DESIGNS.'/'.$window)->assertOk()->assertJsonPath('data.document.version', 1);
            $this->actingAsUser($this->t['admin']);
        }
    }

    /** The windows for what the store shows of one category or brand: a record that is there already is saved. */
    public function test_the_windows_of_the_web_categories_and_brands_are_designed_and_keep_what_the_server_asks_for(): void
    {
        $windows = [
            'window.storefront.category' => ['storefront.categories', 'categories', ['image_media_id', 'banner_media_id', 'description_html']],
            'window.storefront.brand' => ['storefront.brands', 'brands', ['logo_media_id', 'description']],
        ];
        foreach ($windows as $window => [$page, $path, $own]) {
            $definition = AppPages::find($window);
            $this->assertNotNull($definition, $window);
            $this->assertSame(AppPages::find($page)['route'], $definition['route'], $window);
            $this->assertSame(AppPages::find($page)['permissions'], $definition['permissions'], $window);

            $id = $this->start($window);
            $elements = $this->content($id)['sections'][0]['columns'][0]['elements'];
            $this->assertSame([$window.':header', $window.':form', $window.':footer'], array_map(fn (array $e) => $e['props']['part'], $elements), $window);
            $fields = array_column($elements[1]['props']['fields'], 'id');
            $this->assertSame(['is_visible', 'slug', ...array_slice($own, 0, -1), 'ai_writer', ...array_slice($own, -1), 'seo_title', 'seo_description', 'translations'], $fields, $window);
            $this->postJson(self::DOCS."/{$id}/publish")->assertOk();

            // Sent empty, the server asks only for what the window cannot leave out.
            $needed = array_column(array_filter($definition['parts']['form']['fields'], fn (array $field) => $field['required']), 'id');
            $record = $this->postJson("/api/v1/{$path}", ['name' => 'Juices'])->assertCreated()->json('data.id');
            $asked = array_keys($this->putJson("/api/v1/online-catalog/{$path}/{$record}", [])->assertStatus(422)->json('error.details'));
            $this->assertNotSame([], $asked, $window);
            foreach ($asked as $name) {
                $this->assertContains(explode('.', (string) $name, 2)[0], $needed, "{$window}: \"{$name}\" can be left out");
            }
        }
        $this->assertEquals(['window.storefront.category' => 1, 'window.storefront.brand' => 1], $this->getJson('/api/v1/auth/me')->assertOk()->json('data.app_designs'));
    }

    public function test_the_window_of_a_coupons_usage_limit_keeps_its_one_input(): void
    {
        $window = 'window.promotions.coupon-limit';
        $definition = AppPages::find($window);
        $this->assertNotNull($definition);
        $this->assertSame(AppPages::find('promotions.promotion')['route'], $definition['route']);
        $this->assertSame(AppPages::find('promotions.promotion')['permissions'], $definition['permissions']);

        $id = $this->start($window);
        $content = $this->content($id);
        $elements = $content['sections'][0]['columns'][0]['elements'];
        $this->assertSame([$window.':header', $window.':form', $window.':footer'], array_map(fn (array $e) => $e['props']['part'], $elements));
        $this->assertSame(['usage_limit'], array_column($elements[1]['props']['fields'], 'id'));

        // The server takes a change without the limit, yet the window is for nothing else: it stays.
        $hidden = $content;
        $hidden['sections'][0]['columns'][0]['elements'][1]['props']['fields'][0]['hidden'] = true;
        $this->assertStringContainsString('cannot be hidden', $this->save($id, $hidden)->assertStatus(422)->json('error.details.errors.0.message'));
        $this->save($id, $content)->assertOk();
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();

        $promotion = $this->postJson('/api/v1/promotions', ['name' => 'Ten off', 'type' => 'fixed', 'value' => '10', 'scope' => 'order', 'trigger' => 'coupon', 'coupon_code' => 'TEN'])->assertCreated()->json('data.id');
        $coupon = $this->getJson("/api/v1/promotions/{$promotion}/coupons")->assertOk()->json('data.0.id');
        $this->patchJson("/api/v1/coupons/{$coupon}", [])->assertOk();
        $this->patchJson("/api/v1/coupons/{$coupon}", ['usage_limit' => 5])->assertOk()->assertJsonPath('data.usage_limit', 5);
        $this->patchJson("/api/v1/coupons/{$coupon}", ['usage_limit' => null])->assertOk()->assertJsonPath('data.usage_limit', null);
    }

    public function test_the_permission_of_the_page_it_is_opened_from_decides(): void
    {
        $id = $this->start(self::WINDOW);

        // The design permission without the page's own does not open it.
        $this->actingAsUser($this->staff(['app_design.manage', 'app_design.publish']));
        $this->getJson(self::DOCS."/{$id}")->assertForbidden();
        $this->assertNotContains(self::WINDOW, array_column($this->getJson(self::DESIGNS)->assertOk()->json('data'), 'page'));

        $this->actingAsUser($this->staff(['app_design.manage', 'app_design.publish', 'customers.view']));
        $this->save($id, $this->content($id))->assertOk();
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
    }

    public function test_another_organization_does_not_get_the_design_of_a_window(): void
    {
        $id = $this->start(self::WINDOW);
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();

        $other = $this->openStore('Tea House', 'tea.test');
        $this->actingAsUser($other['admin']);
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', []);
        $this->getJson(self::DESIGNS.'/'.self::WINDOW)->assertNotFound();
        $this->getJson(self::DOCS."/{$id}")->assertNotFound();
    }
}
