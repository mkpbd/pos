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
 * PB1: "Duplicate page" — a new campaign page from another page's draft: the copy is a draft
 * only (never published), the source is unchanged, A/B tests become drafts, custom HTML is left
 * out without its permission, other kinds are refused, the address must be free, permissions and
 * isolation.
 */
class BuilderDuplicatePagePb1Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    /**
     * @param  array<string, mixed>  $extra
     * @return array<string, mixed>
     */
    private function section(string $id, array $extra = [], ?array $element = null): array
    {
        return $extra + ['id' => $id, 'type' => 'section', 'columns' => [['id' => 'c'.$id, 'width' => ['base' => 100], 'elements' => [
            $element ?? ['id' => 'e'.$id, 'type' => 'heading', 'props' => ['text' => 'Hello '.$id, 'level' => 2]],
        ]]]];
    }

    /**
     * @param  array<string, mixed>  $content
     */
    private function page(string $key, string $title, array $content): string
    {
        $id = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => $key, 'title' => $title])->assertCreated()->json('data.id');
        $this->putJson(self::DOCS."/{$id}/draft", ['revision' => 0, 'content' => ['schema_version' => 1] + $content])->assertOk();

        return $id;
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

    public function test_a_page_is_copied_as_a_new_unpublished_campaign_page_and_the_source_is_unchanged(): void
    {
        $source = $this->page('landing:eid', 'Eid sale', ['sections' => [$this->section('s_one'), $this->section('s_two', ['hidden' => true])]]);
        $this->postJson(self::DOCS."/{$source}/publish")->assertOk();
        $before = $this->getJson(self::DOCS."/{$source}")->assertOk()->json('data');

        $response = $this->duplicate($source, ['title' => 'Eid sale (copy)', 'key' => 'landing:eid-copy'])->assertCreated();
        $copy = $response->json('data.document');
        $this->assertSame('landing:eid-copy', $copy['key']);
        $this->assertSame('Eid sale (copy)', $copy['title']);
        $this->assertSame('page', $copy['kind']);
        $this->assertSame([], $response->json('data.dropped_elements'));

        $copied = $this->getJson(self::DOCS."/{$copy['id']}")->assertOk()->json('data');
        $this->assertNull($copied['published']);
        $this->assertSame(0, $copied['draft_revision']);
        $this->assertSame(['s_one', 's_two'], array_column($copied['content']['sections'], 'id'));
        $this->assertTrue($copied['content']['sections'][1]['hidden']);
        $this->assertSame('Hello s_one', $copied['content']['sections'][0]['columns'][0]['elements'][0]['props']['text']);

        // The source: same draft, same revision, still live.
        $after = $this->getJson(self::DOCS."/{$source}")->assertOk()->json('data');
        $this->assertSame($before['draft_revision'], $after['draft_revision']);
        $this->assertSame($before['content'], $after['content']);
        $this->assertNotNull($after['published']);
        $this->assertSame($before['published'], $after['published']);

        $audit = DB::table('audit_logs')->where('action', 'storefront.builder_created')->where('subject_id', $copy['id'])->sole();
        $values = json_decode((string) $audit->new_values, true);
        $this->assertSame('copy', $values['from']);
        $this->assertSame($source, $values['source_id']);
    }

    public function test_the_home_page_is_copied_with_its_ab_tests_as_drafts(): void
    {
        $home = $this->page('home', 'Home', [
            'sections' => [
                $this->section('s_a', ['experiment' => ['id' => 'x_hero', 'arm' => 'A']]),
                $this->section('s_b', ['experiment' => ['id' => 'x_hero', 'arm' => 'B']]),
            ],
            'experiments' => [['id' => 'x_hero', 'name' => 'Hero test', 'goal' => 'orders', 'split' => 50]],
        ]);
        $this->postJson(self::DOCS."/{$home}/experiments/x_hero/start", ['revision' => 1])->assertOk();
        $this->assertSame('running', $this->getJson(self::DOCS."/{$home}")->json('data.content.experiments.0.status'));

        $copy = $this->duplicate($home, ['title' => 'Home test', 'key' => 'landing:home-test'])->assertCreated()->json('data.document.id');

        $experiment = $this->getJson(self::DOCS."/{$copy}")->assertOk()->json('data.content.experiments.0');
        $this->assertSame('draft', $experiment['status']);
        $this->assertNull($experiment['started_at']);
        $this->assertNull($experiment['winner']);
        // The source's test keeps running.
        $this->assertSame('running', $this->getJson(self::DOCS."/{$home}")->json('data.content.experiments.0.status'));
    }

    public function test_custom_html_is_left_out_without_its_permission(): void
    {
        $html = ['id' => 'e_html', 'type' => 'custom_html', 'props' => ['html' => '<p>Hand made</p>']];
        $source = $this->page('landing:eid', 'Eid sale', ['sections' => [$this->section('s_one'), $this->section('s_html', [], $html)]]);

        // The admin has storefront.custom_html: kept.
        $kept = $this->duplicate($source, ['title' => 'Copy A', 'key' => 'landing:copy-a'])->assertCreated();
        $this->assertSame([], $kept->json('data.dropped_elements'));
        $this->assertSame('custom_html', $this->getJson(self::DOCS.'/'.$kept->json('data.document.id'))->json('data.content.sections.1.columns.0.elements.0.type'));

        $this->actingAsUser($this->staff(['storefront.view', 'storefront.manage']));
        $left = $this->duplicate($source, ['title' => 'Copy B', 'key' => 'landing:copy-b'])->assertCreated();
        $this->assertSame([['type' => 'custom_html', 'count' => 1]], $left->json('data.dropped_elements'));
        $content = $this->getJson(self::DOCS.'/'.$left->json('data.document.id'))->assertOk()->json('data.content');
        $this->assertStringNotContainsString('custom_html', (string) json_encode($content));
        $this->assertSame('s_one', $content['sections'][0]['id']);
    }

    public function test_other_kinds_taken_and_bad_addresses_are_refused(): void
    {
        $source = $this->page('landing:eid', 'Eid sale', ['sections' => [$this->section('s_one')]]);
        $header = $this->postJson(self::DOCS, ['kind' => 'header', 'key' => 'header', 'title' => 'Header'])->assertCreated()->json('data.id');

        $this->duplicate($header, ['title' => 'X', 'key' => 'landing:xx'])->assertUnprocessable()->assertJsonPath('error.code', 'NOT_COPYABLE');
        $this->duplicate($source, ['title' => 'X', 'key' => 'landing:eid'])->assertStatus(409)->assertJsonPath('error.code', 'DOCUMENT_EXISTS');
        $this->duplicate($source, ['title' => 'X', 'key' => 'landing:home'])->assertUnprocessable();
        $this->duplicate($source, ['title' => 'X', 'key' => 'home'])->assertUnprocessable();
        $this->duplicate($source, ['title' => 'X', 'key' => 'landing:Bad Slug'])->assertUnprocessable();
        $this->duplicate($source, ['key' => 'landing:no-title'])->assertUnprocessable();
        $this->assertSame(0, DB::table('builder_documents')->where('key', 'like', 'landing:x%')->orWhere('key', 'landing:no-title')->count());
    }

    public function test_duplicating_needs_storefront_manage_and_stays_in_the_store(): void
    {
        $source = $this->page('landing:eid', 'Eid sale', ['sections' => [$this->section('s_one')]]);

        $this->actingAsUser($this->staff(['storefront.view']));
        $this->duplicate($source, ['title' => 'X', 'key' => 'landing:view-only'])->assertForbidden();

        $this->openStore('Other Shop', 'other.test');
        $this->duplicate($source, ['title' => 'X', 'key' => 'landing:stolen'])->assertNotFound();
        $this->assertSame(0, DB::table('builder_documents')->whereIn('key', ['landing:view-only', 'landing:stolen'])->count());
    }
}
