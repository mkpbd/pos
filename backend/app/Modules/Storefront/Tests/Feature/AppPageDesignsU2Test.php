<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\AppPages;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Users\Infrastructure\Models\Permission;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * U2: admin pages designed as a whole — each page's one part, what a design may say of its title
 * and description, that every page of the list can be started, saved and published, and who may
 * design a page whose route asks for one of several permissions, for several, or for none.
 */
class AppPageDesignsU2Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const DESIGNS = '/api/v1/app-designs';

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    private function start(string $page): string
    {
        return $this->postJson(self::DOCS, ['kind' => 'app', 'key' => AppPages::PREFIX.$page, 'title' => $page, 'from' => 'starter'])->assertCreated()->json('data.id');
    }

    /**
     * Save the starter design with changes of the fields of one of its parts (field id => changes): the first, unless another is named.
     *
     * @param  array<string, array<string, mixed>>  $fields
     */
    private function saveFields(string $id, array $fields, int $element = 0): TestResponse
    {
        $content = $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.content');
        $props = &$content['sections'][0]['columns'][0]['elements'][$element]['props'];
        $props['fields'] = array_map(fn (array $field) => ($fields[$field['id']] ?? []) + $field, $props['fields']);
        unset($props);
        $revision = $this->inTenant($this->t['organization'], fn () => BuilderDocument::query()->findOrFail($id)->draft_revision);

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => $content]);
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

    /** @return list<string> the pages a designer with these permissions as well may design */
    private function designable(string ...$permissions): array
    {
        $this->actingAsUser($this->staff(['app_design.manage', ...$permissions]));

        return array_column($this->getJson(self::DESIGNS)->assertOk()->json('data'), 'page');
    }

    public function test_the_words_of_a_page_designed_as_a_whole_go_live(): void
    {
        $id = $this->start('gift-cards');
        $saved = $this->saveFields($id, ['title' => ['label' => 'Points'], 'description' => ['hidden' => true]])->assertOk()->json('data.content.sections.0.columns.0.elements');
        $this->assertSame(['gift-cards:page'], array_column(array_column($saved, 'props'), 'part'));
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();

        $this->actingAsUser($this->staff(['gift_cards.view']));
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', ['gift-cards' => 1]);
        $fields = $this->getJson(self::DESIGNS.'/gift-cards')->assertOk()->json('data.sections.0.columns.0.elements.0.props.fields');
        $this->assertSame(['title' => 'Points', 'description' => ''], array_column($fields, 'label', 'id'));
        $this->assertSame(['title' => false, 'description' => true], array_column($fields, 'hidden', 'id'));
    }

    public function test_the_page_itself_stays_and_so_does_its_title(): void
    {
        $id = $this->start('gift-cards');
        $error = $this->saveFields($id, ['title' => ['hidden' => true]])->assertStatus(422)->json('error.details.errors.0.message');
        $this->assertStringContainsString('cannot be hidden', $error);

        $revision = $this->inTenant($this->t['organization'], fn () => BuilderDocument::query()->findOrFail($id)->draft_revision);
        $content = $this->getJson(self::DOCS."/{$id}")->json('data.content');
        $content['sections'][0]['columns'][0]['elements'] = [['id' => 'note', 'type' => 'text', 'props' => ['html' => '<p>Only a note</p>']]];
        $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => $content])->assertOk();
        $this->postJson(self::DOCS."/{$id}/publish")->assertStatus(422)->assertJsonPath('error.code', 'APP_PART_MISSING');
    }

    public function test_live_words_are_not_replaced(): void
    {
        // The title is the report's name, the description its live text: words sent for it are dropped.
        $this->assertSame(['back', 'header'], array_slice(array_keys(AppPages::find('reports.report')['parts']), 0, 2));
        $this->assertSame(['description', 'export'], array_column(AppPages::find('reports.report')['parts']['header']['fields'], 'id'));
        $id = $this->start('reports.report');
        $fields = $this->saveFields($id, ['description' => ['label' => 'Old words', 'hidden' => true]], 1)->assertOk()
            ->json('data.content.sections.0.columns.0.elements.1.props.fields');
        $this->assertEquals(['id' => 'description', 'label' => '', 'hidden' => true, 'width' => null], $fields[0]);
        $this->assertSame(['description', 'export'], array_column($fields, 'id'));
    }

    /** Every page of the list, as its designer gets it first: valid, unchanged by saving, complete. */
    public function test_every_page_has_a_starter_design_the_schema_takes_as_it_is(): void
    {
        foreach (AppPages::all() as $page => $definition) {
            $starter = AppPages::starter($page);
            $clean = BuilderDocumentSchema::normalize($starter, AppPages::PREFIX.$page);
            $this->assertEquals($starter['sections'][0]['columns'][0]['elements'][0]['props'], $clean['sections'][0]['columns'][0]['elements'][0]['props'], $page);
            $this->assertNotEmpty(AppPages::requiredParts($page), $page);
            $this->assertMatchesRegularExpression('/^[a-z0-9._-]{2,80}$/', $page);
            $this->assertLessThanOrEqual(120, mb_strlen($definition['title']), $page);
        }
        $this->assertGreaterThanOrEqual(170, count(AppPages::all()));
    }

    /** A misspelt or removed permission would shut every designer out of its page. */
    public function test_every_permission_a_page_asks_for_exists(): void
    {
        $asked = array_unique(array_merge(...array_merge(...array_values(array_map(fn (array $page) => $page['permissions'], AppPages::all())))));
        $this->assertSame([], array_values(array_diff($asked, Permission::query()->pluck((new Permission)->getKeyName())->all())));
    }

    public function test_a_page_asks_the_designer_for_what_its_route_asks(): void
    {
        // Nothing asked: every designer. The pages of others stay out of the list.
        $everyone = array_keys(array_filter(AppPages::all(), fn (array $page) => $page['permissions'] === []));
        $this->assertContains('profile', $everyone);
        $this->assertSame($everyone, $this->designable());

        // Any one of a group will do.
        $this->assertSame([['ai.insights', 'ai.ask']], AppPages::find('ai')['permissions']);
        $this->assertContains('ai', $this->designable('ai.ask'));
        $this->assertContains('ai', $this->designable('ai.insights'));

        // Every group must hold.
        $this->assertSame([['sales.view'], ['returns.create']], AppPages::find('sales.sale.return')['permissions']);
        $this->assertNotContains('sales.sale.return', $this->designable('sales.view'));
        $this->assertNotContains('sales.sale.return', $this->designable('returns.create'));
        $this->postJson(self::DOCS, ['kind' => 'app', 'key' => 'app:sales.sale.return', 'title' => 'X'])->assertForbidden();
        $this->assertContains('sales.sale.return', $this->designable('sales.view', 'returns.create'));
        $this->start('sales.sale.return');
    }

    public function test_designs_of_several_pages_stay_apart_and_in_their_organization(): void
    {
        foreach (['suppliers' => 'Vendors', 'pos' => null, 'dashboard' => 'Today'] as $page => $title) {
            $id = $this->start($page);
            if ($title !== null) {
                $this->saveFields($id, ['title' => ['label' => $title]])->assertOk();
            }
            $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
        }
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', ['dashboard' => 1, 'pos' => 1, 'suppliers' => 1]);
        $this->getJson(self::DESIGNS.'/dashboard')->assertOk()->assertJsonPath('data.sections.0.columns.0.elements.0.props.fields.0.label', 'Today');

        $this->openStore('Other Shop', 'other.test');
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.app_designs', []);
        $this->getJson(self::DESIGNS.'/dashboard')->assertNotFound();
        $this->assertSame([], array_filter(array_column($this->getJson(self::DESIGNS)->assertOk()->json('data'), 'document')));
    }
}
