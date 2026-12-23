<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * PB7: "Duplicate" for global sections — a new global section for the same place from another
 * global's draft (its ids kept), unpublished and used by no page; the source and the pages that
 * show it are unchanged; custom HTML is left out without its permission; permissions, isolation.
 */
class BuilderDuplicateGlobalPb7Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const GLOBALS = '/api/v1/storefront/builder/globals';

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    /**
     * @param  list<array<string, mixed>>|null  $elements
     */
    private function global(string $context = 'page', ?array $elements = null): string
    {
        return $this->postJson(self::DOCS, ['kind' => 'global', 'title' => 'Promo strip', 'context' => $context, 'from' => 'section', 'section' => [
            'id' => 's_promo', 'type' => 'section', 'columns' => [['id' => 'c_promo', 'width' => ['base' => 100], 'elements' => $elements ?? [
                ['id' => 'e_promo', 'type' => 'heading', 'props' => ['text' => 'Free delivery', 'level' => 2]],
            ]]],
        ]])->assertCreated()->json('data.id');
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function duplicate(string $id, array $body): TestResponse
    {
        return $this->postJson(self::DOCS."/{$id}/duplicate", $body);
    }

    /**
     * @param  list<string>  $permissions
     */
    private function staff(array $permissions): User
    {
        $organization = $this->t['organization'];

        return $this->createUserWithRole($organization, $this->inTenant($organization, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Editor '.Str::random(4)]);
            $role->permissions()->sync($permissions);

            return $role;
        }));
    }

    /**
     * @return array<string, mixed>
     */
    private function listed(string $id): array
    {
        return collect($this->getJson(self::GLOBALS)->assertOk()->json('data'))->firstWhere('id', $id);
    }

    public function test_a_global_section_is_copied_unpublished_unused_and_for_the_same_place(): void
    {
        $source = $this->global();
        $this->postJson(self::DOCS."/{$source}/publish")->assertOk();
        $page = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'landing:eid', 'title' => 'Eid sale'])->assertCreated()->json('data.id');
        $this->putJson(self::DOCS."/{$page}/draft", ['revision' => 0, 'content' => ['schema_version' => 1, 'sections' => [
            ['id' => 'g_promo', 'type' => 'global_section', 'ref' => $source],
        ]]])->assertOk();
        $before = $this->getJson(self::DOCS."/{$source}")->assertOk()->json('data');
        $pageBefore = $this->getJson(self::DOCS."/{$page}")->assertOk()->json('data.content');
        $this->assertSame(1, $this->listed($source)['usage_count']);

        // A key in the body is ignored: the server makes the global's key.
        $response = $this->duplicate($source, ['title' => 'Promo strip (copy)', 'key' => 'landing:ignored'])->assertCreated();
        $copy = $response->json('data.document');
        $this->assertSame(['global', 'Promo strip (copy)'], [$copy['kind'], $copy['title']]);
        $this->assertMatchesRegularExpression('/^global:[0-9a-f-]{36}$/', $copy['key']);
        $this->assertSame([], $response->json('data.dropped_elements'));

        $copied = $this->getJson(self::DOCS."/{$copy['id']}")->assertOk()->json('data');
        $this->assertNull($copied['published']);
        $this->assertSame(0, $copied['draft_revision']);
        $this->assertSame($before['content'], $copied['content']);
        $this->assertSame(['context' => 'page', 'usage_count' => 0], array_intersect_key($this->listed($copy['id']), ['context' => 1, 'usage_count' => 1]));
        $this->assertSame(0, DB::table('builder_documents')->where('key', 'landing:ignored')->count());

        // The source and the page that shows it: unchanged.
        $after = $this->getJson(self::DOCS."/{$source}")->assertOk()->json('data');
        $this->assertSame([$before['draft_revision'], $before['content'], $before['published']], [$after['draft_revision'], $after['content'], $after['published']]);
        $this->assertSame($pageBefore, $this->getJson(self::DOCS."/{$page}")->json('data.content'));
        $this->assertSame(1, $this->listed($source)['usage_count']);

        $audit = DB::table('audit_logs')->where('action', 'storefront.builder_created')->where('subject_id', $copy['id'])->sole();
        $values = json_decode((string) $audit->new_values, true);
        $this->assertSame(['copy', $source, 'page'], [$values['from'], $values['source_id'], $values['context']]);

        // The copy publishes and a page can show it.
        $this->postJson(self::DOCS."/{$copy['id']}/publish")->assertOk();
        $this->putJson(self::DOCS."/{$page}/draft", ['revision' => 1, 'content' => ['schema_version' => 1, 'sections' => [
            ['id' => 'g_promo', 'type' => 'global_section', 'ref' => $source],
            ['id' => 'g_copy', 'type' => 'global_section', 'ref' => $copy['id']],
        ]]])->assertOk();
    }

    public function test_a_header_global_stays_a_header_global_and_custom_html_needs_its_permission(): void
    {
        $header = $this->global('header');
        $copy = $this->duplicate($header, ['title' => 'Header strip'])->assertCreated()->json('data.document.id');
        $this->assertSame('header', $this->listed($copy)['context']);

        $html = $this->global('page', [
            ['id' => 'e_promo', 'type' => 'heading', 'props' => ['text' => 'Free delivery', 'level' => 2]],
            ['id' => 'e_html', 'type' => 'custom_html', 'props' => ['html' => '<p>Hand made</p>']],
        ]);
        $kept = $this->duplicate($html, ['title' => 'Kept'])->assertCreated()->json('data.document.id');
        $this->assertSame(['heading', 'custom_html'], array_column($this->getJson(self::DOCS."/{$kept}")->json('data.content.sections.0.columns.0.elements'), 'type'));

        $this->actingAsUser($this->staff(['storefront.view', 'storefront.manage']));
        $left = $this->duplicate($html, ['title' => 'Left out'])->assertCreated();
        $this->assertSame([['type' => 'custom_html', 'count' => 1]], $left->json('data.dropped_elements'));
        $this->assertSame(['heading'], array_column($this->getJson(self::DOCS.'/'.$left->json('data.document.id'))->json('data.content.sections.0.columns.0.elements'), 'type'));
        $this->duplicate($html, [])->assertUnprocessable();
    }

    public function test_duplicating_a_global_needs_storefront_manage_and_stays_in_the_store(): void
    {
        $source = $this->global();
        $count = DB::table('builder_documents')->where('kind', 'global')->count();

        $this->actingAsUser($this->staff(['storefront.view']));
        $this->duplicate($source, ['title' => 'X'])->assertForbidden();

        $this->openStore('Other Shop', 'other.test');
        $this->duplicate($source, ['title' => 'X'])->assertNotFound();
        $this->assertSame($count, DB::table('builder_documents')->where('kind', 'global')->count());
    }
}
