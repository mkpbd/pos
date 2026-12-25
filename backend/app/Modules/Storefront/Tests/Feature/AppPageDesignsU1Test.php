<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\AppPages;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Router;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * U1: designs of application (admin) pages in the page builder (kind `app`) — the starter design,
 * what a design may hold, the parts a page needs to go live, publish / reset, what staff pages get,
 * permissions (the store's and the application's apart, plus the page's own), isolation, and that no
 * other builder route takes such a design.
 */
class AppPageDesignsU1Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const DESIGNS = '/api/v1/app-designs';

    private const PAGE = 'customers.list';

    private const KEY = 'app:customers.list';

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    private function start(string $from = 'starter'): string
    {
        return $this->postJson(self::DOCS, ['kind' => 'app', 'key' => self::KEY, 'title' => 'Customers', 'from' => $from])->assertCreated()->json('data.id');
    }

    /**
     * @param  list<string>  $permissions
     */
    private function staff(array $permissions): User
    {
        $organization = $this->t['organization'];

        return $this->createUserWithRole($organization, $this->inTenant($organization, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Designer '.Str::random(4)]);
            $role->permissions()->sync($permissions);

            return $role;
        }));
    }

    /**
     * @return array<string, mixed>
     */
    private function content(string $id): array
    {
        return $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.content');
    }

    /**
     * @param  array<string, mixed>  $content
     */
    private function save(string $id, array $content): TestResponse
    {
        $revision = $this->inTenant($this->t['organization'], fn () => BuilderDocument::query()->findOrFail($id)->draft_revision);

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => $content]);
    }

    /**
     * The index of a part among the elements of the starter's one column.
     *
     * @param  array<string, mixed>  $content
     */
    private function at(array $content, string $part): int
    {
        return (int) array_search(self::PAGE.':'.$part, array_map(fn (array $e) => $e['props']['part'] ?? null, $content['sections'][0]['columns'][0]['elements']), true);
    }

    public function test_the_starter_holds_every_part_of_the_page_once_in_its_usual_order(): void
    {
        $content = $this->content($this->start());

        $elements = $content['sections'][0]['columns'][0]['elements'];
        $parts = AppPages::find(self::PAGE)['parts'];
        // The page as a whole is for designs that do not take it apart (U2, U4).
        unset($parts['page']);
        $this->assertSame(array_map(fn (string $id) => self::PAGE.':'.$id, array_keys($parts)), array_map(fn (array $e) => $e['props']['part'], $elements));
        $table = $elements[$this->at($content, 'table')]['props'];
        $this->assertSame(array_column($parts['table']['fields'], 'id'), array_column($table['fields'], 'id'));
        // CU1: the check box column for bulk actions comes first, then the customer.
        $this->assertEquals(['id' => 'select', 'label' => '', 'hidden' => false, 'width' => null], $table['fields'][0]);
        $this->assertEquals(['id' => 'customer', 'label' => '', 'hidden' => false, 'width' => null], $table['fields'][1]);

        $this->postJson(self::DOCS, ['kind' => 'app', 'key' => self::KEY, 'title' => 'Again'])->assertStatus(409)->assertJsonPath('error.code', 'DOCUMENT_EXISTS');
        $this->postJson(self::DOCS, ['kind' => 'app', 'key' => 'app:no.such', 'title' => 'X'])->assertStatus(422);
    }

    public function test_a_design_is_saved_published_shown_to_staff_and_reset(): void
    {
        $id = $this->start();
        $content = $this->content($id);
        $table = $this->at($content, 'table');
        $elements = &$content['sections'][0]['columns'][0]['elements'];
        // Phone first and called something else, no group, a fixed width; an unknown column is dropped.
        $fields = array_column($elements[$table]['props']['fields'], null, 'id');
        $phone = ['label' => 'Mobile', 'width' => 160] + $fields['phone'];
        $group = ['hidden' => true] + $fields['group'];
        unset($fields['phone'], $fields['group']);
        $fields = [$phone, $fields['customer'], $group, ...array_values(array_diff_key($fields, ['customer' => true]))];
        $elements[$table]['props']['fields'] = [...$fields, ['id' => 'gone', 'label' => 'x', 'hidden' => false]];
        $elements[$table]['translations'] = ['bn' => ['fields.phone.label' => 'মোবাইল নম্বর']];
        $elements[] = ['id' => 'note', 'type' => 'text', 'props' => ['html' => '<p>Call <b>first</b><script>alert(1)</script></p>'], 'translations' => ['bn' => ['html' => '<p>আগে ফোন করুন</p>']]];
        unset($elements);

        $saved = $this->save($id, $content)->assertOk()->json('data.content');
        $props = $saved['sections'][0]['columns'][0]['elements'][$table]['props'];
        $this->assertSame(['phone', 'customer', 'group'], array_slice(array_column($props['fields'], 'id'), 0, 3));
        $this->assertNotContains('gone', array_column($props['fields'], 'id'));
        $this->assertSame(160, $props['fields'][0]['width']);
        $this->assertStringNotContainsString('alert', json_encode($saved));
        // Saving what was saved changes nothing.
        $this->assertSame($saved, $this->save($id, $saved)->assertOk()->json('data.content'));

        // Nothing for the staff before it is published.
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', []);
        $this->getJson(self::DESIGNS.'/'.self::PAGE)->assertNotFound()->assertJsonPath('error.code', 'NO_APP_DESIGN');

        $this->postJson(self::DOCS."/{$id}/publish")->assertOk()->assertJsonPath('data.published.number', 1);
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', [self::PAGE => 1]);

        // Any member of the organization gets it, in their language.
        $this->actingAsUser($this->staff(['customers.view']));
        $live = $this->getJson(self::DESIGNS.'/'.self::PAGE)->assertOk()->json('data');
        $this->assertSame('Mobile', $live['sections'][0]['columns'][0]['elements'][$table]['props']['fields'][0]['label']);
        $bn = $this->getJson(self::DESIGNS.'/'.self::PAGE.'?lang=bn')->assertOk()->json('data.sections.0.columns.0.elements');
        $this->assertSame('মোবাইল নম্বর', $bn[$table]['props']['fields'][0]['label']);
        $this->assertStringContainsString('আগে ফোন করুন', json_encode(end($bn), JSON_UNESCAPED_UNICODE));

        // Reset to the original page: the draft and the versions stay.
        $this->actingAsUser($this->t['admin']);
        $this->postJson(self::DOCS."/{$id}/unpublish")->assertOk()->assertJsonPath('data.published', null);
        $this->postJson(self::DOCS."/{$id}/unpublish")->assertStatus(409);
        $this->getJson(self::DESIGNS.'/'.self::PAGE)->assertNotFound();
        $this->getJson(self::DOCS."/{$id}/versions")->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_the_parts_a_page_needs_must_be_there_and_always_show(): void
    {
        $id = $this->start();
        $starter = $this->content($id);
        $table = $this->at($starter, 'table');
        $cases = [
            'APP_PART_MISSING' => function (array $c) use ($table) {
                array_splice($c['sections'][0]['columns'][0]['elements'], $table, 1);

                return $c;
            },
            'APP_PART_HIDDEN' => fn (array $c) => array_replace_recursive($c, ['sections' => [['hidden' => true]]]),
            'APP_PART_CONDITIONAL' => fn (array $c) => array_replace_recursive($c, ['sections' => [['columns' => [['elements' => [$table => ['visibility' => ['mobile' => false]]]]]]]]),
        ];
        foreach ($cases as $code => $change) {
            $this->save($id, $change($starter))->assertOk();
            $this->assertContains($code, array_column($this->postJson(self::DOCS."/{$id}/check")->assertOk()->json('data.issues'), 'code'), $code);
            $this->postJson(self::DOCS."/{$id}/publish")->assertStatus(422)->assertJsonPath('error.code', $code);
        }

        // An optional part may go; the check then finds nothing wrong.
        $content = $starter;
        array_splice($content['sections'][0]['columns'][0]['elements'], $this->at($starter, 'filters'), 1);
        $this->save($id, $content)->assertOk();
        $this->postJson(self::DOCS."/{$id}/check")->assertOk()->assertJsonPath('data.counts.error', 0);
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
    }

    public function test_what_a_design_may_not_hold_is_refused(): void
    {
        $id = $this->start();
        $starter = $this->content($id);
        $with = function (array $e) use ($starter) {
            $starter['sections'][0]['columns'][0]['elements'][] = ['id' => 'extra'] + $e;

            return $starter;
        };
        $errors = fn (array $content) => $this->save($id, $content)->assertStatus(422)->json('error.details.errors');

        foreach (['custom_html' => ['html' => '<p>x</p>'], 'product_grid' => [], 'form' => [], 'newsletter_form' => [], 'video' => ['url' => 'https://youtu.be/dQw4w9WgXcQ']] as $type => $props) {
            $this->assertSame('ELEMENT_NOT_ALLOWED', $errors($with(['type' => $type, 'props' => $props]))[0]['code'], $type);
        }
        $this->assertSame('APP_PART_DUPLICATE', $errors($with(['type' => 'app_part', 'props' => ['part' => self::PAGE.':table']]))[0]['code']);
        $this->assertStringContainsString('not on this page', $errors($with(['type' => 'app_part', 'props' => ['part' => self::PAGE.':nope']]))[0]['message']);
        $this->assertStringContainsString('not on this page', $errors($with(['type' => 'app_part', 'props' => ['part' => 'sales.list:table']]))[0]['message']);
        $this->assertSame('APP_NOT_ALLOWED', $errors($with(['type' => 'button', 'props' => ['label' => 'Go', 'link' => ['url' => 'http://example.test/']]]))[0]['code']);
        $this->assertNotEmpty($errors($with(['type' => 'button', 'props' => ['label' => 'Go', 'link' => ['url' => 'javascript:alert(1)']]])));

        $table = $this->at($starter, 'table');
        $hidden = $starter;
        $customer = array_search('customer', array_column($starter['sections'][0]['columns'][0]['elements'][$table]['props']['fields'], 'id'), true);
        $hidden['sections'][0]['columns'][0]['elements'][$table]['props']['fields'][$customer]['hidden'] = true;
        $this->assertStringContainsString('cannot be hidden', $errors($hidden)[0]['message']);
        $wide = $starter;
        $wide['sections'][0]['columns'][0]['elements'][$table]['props']['fields'][0]['width'] = 5000;
        $this->assertStringEndsWith('fields.0.width', $errors($wide)[0]['path']);
        $audience = $starter;
        $audience['sections'][0]['audience'] = ['login' => 'guest'];
        $this->assertSame('APP_NOT_ALLOWED', $errors($audience)[0]['code']);
        $this->assertNotEmpty($errors($starter + ['experiments' => [['id' => 'ex', 'name' => 'x', 'arms' => [['id' => 'a', 'name' => 'A', 'weight' => 50], ['id' => 'b', 'name' => 'B', 'weight' => 50]]]]]));

        // The page's parts are no elements of a store page.
        $page = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'landing:eid', 'title' => 'Eid'])->assertCreated()->json('data.id');
        $this->putJson(self::DOCS."/{$page}/draft", ['revision' => 0, 'content' => $starter])->assertStatus(422)
            ->assertJsonPath('error.details.errors.0.code', 'ELEMENT_NOT_ALLOWED');
    }

    public function test_the_application_permissions_and_the_page_permission_decide(): void
    {
        $id = $this->start();

        // The store's permissions don't open it.
        $this->actingAsUser($this->staff(['storefront.view', 'storefront.manage', 'storefront.publish', 'customers.view']));
        $this->getJson(self::DOCS."/{$id}")->assertForbidden();
        $this->putJson(self::DOCS."/{$id}/draft", ['revision' => 0, 'content' => []])->assertForbidden();
        $this->postJson(self::DOCS."/{$id}/publish")->assertForbidden();
        $this->postJson(self::DOCS, ['kind' => 'app', 'key' => self::KEY, 'title' => 'X'])->assertForbidden();
        $this->getJson(self::DESIGNS)->assertForbidden();
        $this->assertNotContains($id, array_column($this->getJson(self::DOCS)->assertOk()->json('data'), 'id'));

        // Nor does the design permission without the page's own.
        $this->actingAsUser($this->staff(['app_design.manage', 'app_design.publish']));
        $this->getJson(self::DOCS."/{$id}")->assertForbidden();
        $this->assertNotContains(self::PAGE, array_column($this->getJson(self::DESIGNS)->assertOk()->json('data'), 'page'));

        // A designer: drafts, not publishing — and nothing of the store.
        $this->actingAsUser($this->staff(['app_design.manage', 'customers.view']));
        $content = $this->content($id);
        $this->save($id, $content)->assertOk();
        $this->postJson(self::DOCS."/{$id}/presence", ['editing' => true])->assertOk()->assertJsonPath('data.mine', true);
        $this->postJson(self::DOCS."/{$id}/comments", ['body' => 'Looks good'])->assertCreated();
        $this->postJson(self::DOCS."/{$id}/publish")->assertForbidden();
        $this->postJson(self::DOCS."/{$id}/unpublish")->assertForbidden();
        $this->postJson(self::DOCS."/{$id}/schedule", ['publish_at' => now()->addDay()->toIso8601String()])->assertForbidden();
        $this->getJson('/api/v1/storefront/builder/elements')->assertOk();
        $this->getJson('/api/v1/storefront/builder/mentionable?for=app')->assertOk();
        $this->getJson('/api/v1/storefront/builder/mentionable')->assertForbidden();
        $this->getJson(self::DOCS)->assertForbidden();
        $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'landing:eid', 'title' => 'Eid'])->assertForbidden();
        $this->getJson(self::DESIGNS)->assertOk()->assertJsonPath('data.0.page', self::PAGE)->assertJsonPath('data.0.document.id', $id);
        $this->deleteJson(self::DOCS."/{$id}/presence")->assertNoContent();

        $this->actingAsUser($this->staff(['app_design.manage', 'app_design.publish', 'customers.view']));
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
    }

    public function test_another_organization_neither_sees_nor_changes_a_design(): void
    {
        $id = $this->start();
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();

        $this->openStore('Other Shop', 'other.test');
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', []);
        $this->getJson(self::DESIGNS.'/'.self::PAGE)->assertNotFound();
        $this->getJson(self::DESIGNS)->assertOk()->assertJsonPath('data.0.document', null);
        foreach ([['get', ''], ['post', '/publish'], ['post', '/unpublish'], ['delete', '']] as [$method, $path]) {
            $this->json($method, self::DOCS."/{$id}{$path}")->assertNotFound();
        }
        // Their own design of the same page is theirs.
        $this->start();
    }

    /** Every route with a builder document: those that don't say they take application designs answer 404. */
    public function test_no_other_builder_route_takes_a_design_of_an_application_page(): void
    {
        $id = $this->start();
        /** @var Router $router */
        $router = $this->app->make(Router::class);
        $refused = 0;
        foreach ($router->getRoutes()->getRoutes() as $route) {
            if (! str_starts_with($route->uri(), 'api/v1/') || ! str_contains($route->uri(), '{document}') || str_starts_with($route->uri(), 'api/v1/store/')) {
                continue;
            }
            if ($route->getAction('app_designs') === true) {
                $this->assertNotEmpty(array_filter($route->gatherMiddleware(), fn ($m) => is_string($m) && str_starts_with($m, 'can:builder.')), $route->uri());

                continue;
            }
            $uri = strtr($route->uri(), ['{document}' => $id, '{version}' => $id, '{comment}' => $id, '{banner}' => $id, '{experiment}' => 'ex']);
            $this->json($route->methods()[0], '/'.$uri, ['title' => 'Copy', 'key' => 'landing:copy', 'address' => 'copy'])->assertNotFound();
            $refused++;
        }
        $this->assertGreaterThan(8, $refused);
        $this->assertSame(1, $this->inTenant($this->t['organization'], fn () => DB::table('builder_documents')->where('kind', 'app')->count()));
    }

    public function test_the_server_switch_turns_every_design_off(): void
    {
        $id = $this->start();
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
        config(['storefront.app_designs' => false]);

        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', null);
        $this->getJson(self::DESIGNS.'/'.self::PAGE)->assertNotFound();
        $this->getJson(self::DESIGNS)->assertNotFound();
        $this->getJson(self::DOCS."/{$id}")->assertForbidden();
    }

    public function test_publishing_later_restoring_and_the_draft_preview_work_as_on_store_pages(): void
    {
        $id = $this->start();
        $this->postJson(self::DOCS."/{$id}/publish", ['note' => 'First'])->assertOk();
        $starter = $this->content($id);
        $moved = $starter;
        $elements = &$moved['sections'][0]['columns'][0]['elements'];
        $elements[] = array_shift($elements);
        unset($elements);
        $this->save($id, $moved)->assertOk();
        $this->assertSame(self::PAGE.':tabs', $this->getJson(self::DOCS."/{$id}/render?lang=bn")->assertOk()->json('data.sections.0.columns.0.elements.0.props.part'));
        $this->assertNotEmpty($this->getJson(self::DOCS."/{$id}/compare")->assertOk()->json('data.moved'));
        $this->postJson(self::DOCS."/{$id}/checkpoints", ['name' => 'Title last'])->assertCreated();
        $version = $this->getJson(self::DOCS."/{$id}/versions")->assertOk()->json('data.0.id');
        $this->postJson(self::DOCS."/{$id}/versions/{$version}/restore")->assertOk();
        $this->assertSame($starter, $this->content($id));

        $this->postJson(self::DOCS."/{$id}/schedule", ['publish_at' => now()->addHour()->toIso8601String()])->assertOk();
        $this->travel(2)->hours();
        $this->artisan('storefront:publish-scheduled')->assertSuccessful();
        $this->getJson(self::DOCS."/{$id}")->assertOk()->assertJsonPath('data.published.number', 2);
        $this->deleteJson(self::DOCS."/{$id}")->assertNoContent();
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', []);
    }
}
