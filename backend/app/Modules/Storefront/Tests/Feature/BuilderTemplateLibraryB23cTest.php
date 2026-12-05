<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\Media\Infrastructure\Models\Media;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Infrastructure\Models\BuilderTemplate;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * B23c: "my templates" as a library — edit (name, description, category), replace from the
 * canvas, duplicate, whole pages as page templates, export / import as a file between stores;
 * permissions, validation, custom HTML and tenant isolation.
 */
class BuilderTemplateLibraryB23cTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const API = '/api/v1/storefront/builder/templates';

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
        Storage::fake((string) config('media.disk'));
        Queue::fake();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    /**
     * @return array<string, mixed>
     */
    private static function section(string $id, string $text, array $extra = []): array
    {
        return ['id' => $id, 'type' => 'section', 'columns' => [['id' => "c_{$id}", 'width' => ['base' => 100], 'elements' => [
            ['id' => "e_{$id}", 'type' => 'heading', 'props' => ['text' => $text, 'level' => 2]],
            ...$extra,
        ]]]];
    }

    private function save(string $name, array $section, string $context = 'page'): string
    {
        return $this->postJson(self::API, ['name' => $name, 'scope' => 'section', 'context' => $context, 'section' => $section])->assertCreated()->json('data.id');
    }

    private function image(): string
    {
        return $this->post('/api/v1/media', ['file' => UploadedFile::fake()->image('field.jpg', 40, 30)], $this->spaHeaders())->assertSuccessful()->json('data.id');
    }

    /**
     * @param  list<string>  $permissions
     */
    private function staff(array $tenant, array $permissions): User
    {
        $organization = $tenant['organization'];

        return $this->createUserWithRole($organization, $this->inTenant($organization, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Staff '.Str::random(4)]);
            $role->permissions()->sync($permissions);

            return $role;
        }));
    }

    /**
     * @param  array<string, mixed>  $file
     */
    private function import(array|string $file): TestResponse
    {
        return $this->post(self::API.'/import', ['file' => UploadedFile::fake()->createWithContent('templates.json', is_string($file) ? $file : (string) json_encode($file))], $this->spaHeaders());
    }

    private function mediaCount(string $organizationId): int
    {
        return Media::query()->withoutGlobalScopes()->where('organization_id', $organizationId)->count();
    }

    public function test_an_own_template_is_renamed_described_and_filed_under_a_category(): void
    {
        $id = $this->save('Promise band', self::section('s_a', 'Our promise'));

        $edited = $this->patchJson(self::API."/{$id}", ['name' => ' Eid promise ', 'description' => 'Yellow band', 'category' => 'hero'])->assertOk()->json('data');
        $this->assertSame(['Eid promise', 'Yellow band', 'hero', 'mine'], [$edited['name'], $edited['description'], $edited['category'], $edited['source']]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'storefront.builder_template_updated']);
        $this->assertSame('hero', collect($this->getJson(self::API.'?source=mine')->json('data'))->firstWhere('id', $id)['category']);

        // Partial edits keep the rest; `saved` files it back; an empty description clears it.
        $this->patchJson(self::API."/{$id}", ['category' => 'saved', 'description' => ''])->assertOk()
            ->assertJsonPath('data.category', 'saved')->assertJsonPath('data.description', null)->assertJsonPath('data.name', 'Eid promise');

        // Validation: categories that exist only, a name.
        $this->patchJson(self::API."/{$id}", ['category' => 'made-up'])->assertUnprocessable()->assertJsonValidationErrors('category', 'error.details');
        $this->patchJson(self::API."/{$id}", ['name' => ''])->assertUnprocessable()->assertJsonValidationErrors('name', 'error.details');
        $this->patchJson(self::API."/{$id}", ['name' => str_repeat('x', 121)])->assertUnprocessable();
        // Built-ins are not editable.
        $this->patchJson(self::API.'/vegan-hero-slider', ['name' => 'X'])->assertNotFound();

        // Saving can pick a category too.
        $this->postJson(self::API, ['name' => 'C', 'scope' => 'section', 'context' => 'page', 'category' => 'cta', 'section' => self::section('s_c', 'Call')])
            ->assertCreated()->assertJsonPath('data.category', 'cta');
    }

    public function test_replace_with_the_selected_section_validates_like_saving(): void
    {
        $id = $this->save('Band', self::section('s_a', 'Old text'));
        $this->patchJson(self::API."/{$id}", ['description' => 'Kept', 'category' => 'cta'])->assertOk();

        $replaced = $this->putJson(self::API."/{$id}/content", ['context' => 'header', 'section' => self::section('s_b', 'New text', [['id' => 'e_cart', 'type' => 'cart_icon', 'props' => []]])])
            ->assertOk()->json('data');
        $this->assertSame(['Band', 'Kept', 'cta', ['header']], [$replaced['name'], $replaced['description'], $replaced['category'], $replaced['allowed_in']]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'storefront.builder_template_replaced']);
        $nodes = $this->postJson(self::API."/{$id}/instantiate", ['context' => 'header'])->assertOk()->json('data.nodes');
        $this->assertSame('New text', $nodes[0]['columns'][0]['elements'][0]['props']['text']);

        // Invalid content and elements not allowed in the context are refused; nothing changes.
        $this->putJson(self::API."/{$id}/content", ['context' => 'page', 'section' => ['id' => 'x', 'columns' => []]])
            ->assertUnprocessable()->assertJsonPath('error.code', 'DOCUMENT_INVALID');
        $this->putJson(self::API."/{$id}/content", ['context' => 'page', 'section' => self::section('s_c', 'X', [['id' => 'e_cart', 'type' => 'cart_icon', 'props' => []]])])
            ->assertUnprocessable()->assertJsonPath('error.details.errors.0.code', 'ELEMENT_NOT_ALLOWED');
        // A section template takes a section, not a page.
        $this->putJson(self::API."/{$id}/content", ['context' => 'page', 'sections' => [self::section('s_d', 'X')]])
            ->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_SCOPE_MISMATCH');
        $this->putJson(self::API."/{$id}/content", ['context' => 'page'])->assertUnprocessable()->assertJsonValidationErrors('section', 'error.details');
        $this->assertSame(['header'], $this->getJson(self::API.'?source=mine')->json('data.0.allowed_in'));

        // Custom HTML needs its permission (the admin has it).
        $html = self::section('s_h', 'With code', [['id' => 'e_html', 'type' => 'custom_html', 'props' => ['html' => '<p>Hand made</p>']]]);
        $this->putJson(self::API."/{$id}/content", ['context' => 'page', 'section' => $html])->assertOk();
        $this->actingAsUser($this->staff($this->t, ['storefront.view', 'storefront.manage']));
        $this->putJson(self::API."/{$id}/content", ['context' => 'page', 'section' => $html])
            ->assertForbidden()->assertJsonPath('error.code', 'CUSTOM_HTML_FORBIDDEN')->assertJsonPath('error.details.errors.0.node_id', 'e_html');
        $this->postJson(self::API, ['name' => 'Code', 'scope' => 'section', 'context' => 'page', 'section' => $html])
            ->assertForbidden()->assertJsonPath('error.code', 'CUSTOM_HTML_FORBIDDEN');
        $this->putJson(self::API."/{$id}/content", ['context' => 'page', 'section' => self::section('s_e', 'Plain')])->assertOk();
    }

    public function test_duplicate_and_whole_page_templates(): void
    {
        // A whole page: version B sections of an A/B test and the test markers are left out.
        $a = self::section('s_a', 'Version A');
        $a['experiment'] = ['id' => 'hero', 'arm' => 'A'];
        $b = self::section('s_b', 'Version B');
        $b['experiment'] = ['id' => 'hero', 'arm' => 'B'];
        $page = $this->postJson(self::API, ['name' => 'Eid page', 'scope' => 'page', 'context' => 'page', 'sections' => [$a, $b, self::section('s_c', 'Order now')]])
            ->assertCreated()->json('data');
        $this->assertSame(['page', 'saved', 'mine'], [$page['scope'], $page['category'], $page['source']]);
        $this->assertContains('page', $page['allowed_in']);
        $this->assertContains($page['id'], array_column($this->getJson(self::API.'?scope=page&context=page')->json('data'), 'id'));
        $nodes = $this->postJson(self::API."/{$page['id']}/instantiate", ['context' => 'page'])->assertOk()->json('data.nodes');
        $this->assertSame(['Version A', 'Order now'], array_map(fn (array $s) => $s['columns'][0]['elements'][0]['props']['text'], $nodes));
        $this->assertArrayNotHasKey('experiment', $nodes[0]);
        $this->postJson(self::API, ['name' => 'Empty', 'scope' => 'page', 'context' => 'page', 'sections' => []])->assertUnprocessable()->assertJsonValidationErrors('sections', 'error.details');
        $this->postJson(self::API, ['name' => 'Both', 'scope' => 'section', 'context' => 'page', 'section' => $a, 'sections' => [$a]])->assertUnprocessable();
        // A page template is replaced with a page.
        $this->putJson(self::API."/{$page['id']}/content", ['context' => 'page', 'section' => $a])->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_SCOPE_MISMATCH');
        $this->putJson(self::API."/{$page['id']}/content", ['context' => 'page', 'sections' => [self::section('s_x', 'One'), self::section('s_y', 'Two')]])->assertOk();

        // Duplicate: a copy with "(copy)", same content.
        $copy = $this->postJson(self::API."/{$page['id']}/duplicate")->assertCreated()->json('data');
        $this->assertSame(['Eid page (copy)', 'page'], [$copy['name'], $copy['scope']]);
        $this->assertNotSame($page['id'], $copy['id']);
        $this->assertCount(2, $this->postJson(self::API."/{$copy['id']}/instantiate", ['context' => 'page'])->json('data.nodes'));
        $this->assertDatabaseHas('audit_logs', ['action' => 'storefront.builder_template_duplicated']);
        $this->postJson(self::API.'/vegan-hero-slider/duplicate')->assertNotFound();

        // Within the organization's limit.
        $this->inTenant($this->t['organization'], function () {
            for ($i = BuilderTemplate::query()->count(); $i < 100; $i++) {
                BuilderTemplate::query()->create(['scope' => 'section', 'name' => "T{$i}", 'content' => ['context' => 'page', 'allowed_in' => ['page'], 'section' => []]]);
            }
        });
        $this->postJson(self::API."/{$page['id']}/duplicate")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_LIMIT_REACHED');
    }

    public function test_templates_move_to_another_store_as_a_file(): void
    {
        $berry = $this->t;
        $photo = $this->image();
        $withPhoto = self::section('s_p', 'Fresh fruit', [
            ['id' => 'e_photo', 'type' => 'image', 'props' => ['media_id' => $photo, 'alt' => 'Field']],
            ['id' => 'e_html', 'type' => 'custom_html', 'props' => ['html' => '<p>Hand made</p>']],
        ]);
        $section = $this->save('Fruit band', $withPhoto);
        $this->patchJson(self::API."/{$section}", ['description' => 'With a photo', 'category' => 'hero'])->assertOk();
        $page = $this->postJson(self::API, ['name' => 'Two parts', 'scope' => 'page', 'context' => 'page', 'sections' => [self::section('s_1', 'One'), self::section('s_2', 'Two')]])->assertCreated()->json('data.id');

        $response = $this->postJson(self::API.'/export', ['ids' => [$section, $page]])->assertOk();
        $this->assertStringContainsString('attachment; filename="my-templates.json"', (string) $response->headers->get('Content-Disposition'));
        $file = $response->json();
        $this->assertSame(['pos-builder-templates', 1], [$file['format'], $file['version']]);
        $this->assertSame([
            ['section', 'Fruit band', 'With a photo', 'hero', 'page'],
            ['page', 'Two parts', null, 'saved', 'page'],
        ], array_map(fn (array $t) => [$t['scope'], $t['name'], $t['description'], $t['category'], $t['context']], $file['templates']));
        // No ids of this store travel: the photo is a reference with its bytes.
        $json = (string) json_encode($file);
        $this->assertStringNotContainsString($photo, $json);
        $this->assertStringNotContainsString($section, $json);
        $this->assertStringNotContainsString($berry['organization']->id, $json);
        $this->assertSame('@ref:media:1', $file['templates'][0]['sections'][0]['columns'][0]['elements'][1]['props']['media_id']);
        $this->assertCount(1, $file['media']);
        $this->assertCount(2, $file['templates'][1]['sections']);
        $this->assertDatabaseHas('audit_logs', ['action' => 'storefront.builder_templates_exported']);
        $this->assertStringContainsString('filename="fruit-band.json"', (string) $this->postJson(self::API.'/export', ['ids' => [$section]])->assertOk()->headers->get('Content-Disposition'));

        // Another store, by someone without the custom HTML permission.
        $olive = $this->openStore('Olive Tree', 'olive.test');
        $this->actingAsUser($this->staff($olive, ['storefront.view', 'storefront.manage']));
        $report = $this->import($file)->assertCreated()->json('data');
        $this->assertSame(['Fruit band', 'Two parts'], array_column($report['templates'], 'name'));
        $this->assertSame(['hero', 'saved'], array_column($report['templates'], 'category'));
        $this->assertSame(1, $report['mapped']['media']);
        $this->assertSame([['type' => 'custom_html', 'count' => 1]], $report['dropped_elements']);
        $this->assertSame([], $report['skipped']);
        $this->assertSame(1, $this->mediaCount($olive['organization']->id));
        $this->assertDatabaseHas('audit_logs', ['action' => 'storefront.builder_templates_imported', 'organization_id' => $olive['organization']->id]);

        // The photo is the importing store's own; custom HTML is left out.
        $imported = $this->inTenant($olive['organization'], fn () => BuilderTemplate::query()->findOrFail($report['templates'][0]['id']));
        $elements = $imported->content['section']['columns'][0]['elements'];
        $this->assertSame(['heading', 'image'], array_column($elements, 'type'));
        $oliveMedia = Media::query()->withoutGlobalScopes()->findOrFail($elements[1]['props']['media_id']);
        $this->assertSame($olive['organization']->id, $oliveMedia->organization_id);
        $this->assertNotSame($photo, $oliveMedia->id);
        $this->postJson(self::API."/{$report['templates'][0]['id']}/instantiate", ['context' => 'page'])->assertOk();

        // Importing again reuses the same picture.
        $this->import($file)->assertCreated();
        $this->assertSame(1, $this->mediaCount($olive['organization']->id));
        $this->assertSame(4, $this->inTenant($olive['organization'], fn () => BuilderTemplate::query()->count()));
    }

    public function test_import_checks_the_file_and_the_limit(): void
    {
        $this->import('not json')->assertUnprocessable()->assertJsonPath('error.code', 'IMPORT_INVALID')->assertJsonPath('error.details.reason', 'not_json');
        $this->import(['format' => 'pos-builder-page', 'version' => 1])->assertUnprocessable()->assertJsonPath('error.details.reason', 'format');
        $this->import(['format' => 'pos-builder-templates', 'version' => 2])->assertUnprocessable()->assertJsonPath('error.details.reason', 'version');
        $this->import(['format' => 'pos-builder-templates', 'version' => 1, 'templates' => [['scope' => 'site', 'name' => 'X', 'context' => 'page', 'sections' => []]], 'media' => [], 'references' => []])
            ->assertUnprocessable()->assertJsonPath('error.details.reason', 'structure');
        $this->post(self::API.'/import', ['file' => UploadedFile::fake()->create('t.json', 31 * 1024)], $this->spaHeaders())
            ->assertUnprocessable()->assertJsonPath('error.code', 'IMPORT_TOO_LARGE');

        // An unknown reference leaves its element; a template left empty is skipped.
        $file = ['format' => 'pos-builder-templates', 'version' => 1, 'media' => [], 'references' => [], 'templates' => [
            ['scope' => 'section', 'name' => 'Gone photo', 'description' => null, 'category' => 'no-such', 'context' => 'page', 'sections' => [
                ['id' => 's_1', 'type' => 'section', 'columns' => [['id' => 'c_1', 'width' => ['base' => 100], 'elements' => [
                    ['id' => 'e_1', 'type' => 'heading', 'props' => ['text' => 'Kept']],
                    ['id' => 'e_2', 'type' => 'image', 'props' => ['media_id' => '@ref:media:7', 'alt' => 'x']],
                ]]]],
            ]],
            ['scope' => 'section', 'name' => 'Nothing left', 'context' => 'page', 'sections' => [
                ['id' => 's_2', 'type' => 'section', 'columns' => [['id' => 'c_2', 'width' => ['base' => 100], 'elements' => [
                    ['id' => 'e_3', 'type' => 'image', 'props' => ['media_id' => '@ref:media:8', 'alt' => 'x']],
                ]]]],
            ]],
        ]];
        $report = $this->import($file)->assertCreated()->json('data');
        $this->assertSame(['Gone photo'], array_column($report['templates'], 'name'));
        // An unknown category is filed as saved.
        $this->assertSame('saved', $report['templates'][0]['category']);
        $this->assertSame(['Nothing left'], $report['skipped']);

        // More than there is room for: nothing imported.
        $this->inTenant($this->t['organization'], function () {
            for ($i = BuilderTemplate::query()->count(); $i < 99; $i++) {
                BuilderTemplate::query()->create(['scope' => 'section', 'name' => "T{$i}", 'content' => ['context' => 'page', 'allowed_in' => ['page'], 'section' => []]]);
            }
        });
        $this->import($file)->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_LIMIT_REACHED');
        $this->assertSame(99, $this->inTenant($this->t['organization'], fn () => BuilderTemplate::query()->count()));
    }

    public function test_permissions_and_tenant_isolation(): void
    {
        $berry = $this->t;
        $id = $this->save('Berry band', self::section('s_a', 'Berry secret'));
        $file = $this->postJson(self::API.'/export', ['ids' => [$id]])->assertOk()->json();

        // Reading templates is not managing them.
        $this->actingAsUser($this->staff($berry, ['storefront.view']));
        $this->patchJson(self::API."/{$id}", ['name' => 'X'])->assertForbidden();
        $this->putJson(self::API."/{$id}/content", ['context' => 'page', 'section' => self::section('s_b', 'X')])->assertForbidden();
        $this->postJson(self::API."/{$id}/duplicate")->assertForbidden();
        $this->postJson(self::API.'/export', ['ids' => [$id]])->assertForbidden();
        $this->import($file)->assertForbidden();

        // Another organization sees, edits, replaces, copies and downloads none of them.
        $olive = $this->openStore('Olive Tree', 'olive.test');
        $this->patchJson(self::API."/{$id}", ['name' => 'Mine now'])->assertNotFound();
        $this->putJson(self::API."/{$id}/content", ['context' => 'page', 'section' => self::section('s_b', 'X')])->assertNotFound();
        $this->postJson(self::API."/{$id}/duplicate")->assertNotFound();
        $this->postJson(self::API.'/export', ['ids' => [$id]])->assertNotFound();
        $own = $this->save('Olive band', self::section('s_o', 'Olive'));
        $this->postJson(self::API.'/export', ['ids' => [$own, $id]])->assertNotFound();
        $this->assertSame([$own], array_column($this->getJson(self::API.'?source=mine')->json('data'), 'id'));
        // An imported copy is its own (a new id, in its organization).
        $copy = $this->import($file)->assertCreated()->json('data.templates.0.id');
        $this->assertNotSame($id, $copy);
        $this->assertSame($olive['organization']->id, BuilderTemplate::query()->withoutGlobalScopes()->findOrFail($copy)->organization_id);

        $this->actingAsUser($berry['admin']);
        $this->assertSame(['Berry band'], array_column($this->getJson(self::API.'?source=mine')->json('data'), 'name'));
        $this->patchJson(self::API."/{$copy}", ['name' => 'X'])->assertNotFound();
        $this->postJson(self::API."/{$copy}/duplicate")->assertNotFound();
    }
}
