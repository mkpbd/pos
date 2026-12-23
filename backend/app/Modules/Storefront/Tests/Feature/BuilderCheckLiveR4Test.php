<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * R4: `storefront:builder-check-live` checks every live builder document (save rules + the
 * storefront render, English and Bangla) without changing anything, dumps the render payloads
 * for the storefront renderer, and fails when a live version no longer passes. PostgreSQL.
 */
class BuilderCheckLiveR4Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    /** @var array<string, mixed> */
    private array $t;

    private string $dump;

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
        $this->dump = sys_get_temp_dir().'/builder-live-'.Str::random(8);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->dump);
        parent::tearDown();
    }

    private function page(string $key, string $text, bool $publish = true): string
    {
        $id = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => $key, 'title' => $text])->assertCreated()->json('data.id');
        $revision = $this->getJson(self::DOCS."/{$id}")->json('data.draft_revision');
        $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => ['schema_version' => 1, 'sections' => [['id' => 's_main', 'type' => 'section', 'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => [['id' => 'e_title', 'type' => 'heading', 'props' => ['text' => $text]]]]]]]]])->assertOk();
        if ($publish) {
            $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
        }

        return $id;
    }

    /** @return array<string, int> row counts of the builder tables, to show nothing changed */
    private function counts(): array
    {
        return collect(['builder_documents', 'builder_versions', 'builder_audits'])
            ->filter(fn ($table) => DB::getSchemaBuilder()->hasTable($table))
            ->mapWithKeys(fn ($table) => [$table => DB::table($table)->count()])->all();
    }

    public function test_checks_and_dumps_every_live_page_in_both_languages_without_changing_anything(): void
    {
        $this->page('home', 'Fresh sweets');
        $this->page('landing:eid', 'Eid offers');
        $this->page('landing:draft-only', 'Not live yet', publish: false);
        $before = $this->counts();
        $draft = DB::table('builder_documents')->where('key', 'home')->value('updated_at');

        $this->artisan('storefront:builder-check-live', ['--dump' => $this->dump])
            ->expectsOutputToContain('Checked 2 live document(s): 2 passed, 0 failed. Wrote 4 payload(s)')
            ->assertExitCode(0);

        $this->assertSame($before, $this->counts());
        $this->assertSame($draft, DB::table('builder_documents')->where('key', 'home')->value('updated_at'));
        $files = collect(File::files($this->dump))->map(fn ($f) => $f->getFilename())->sort()->values()->all();
        $org = $this->t['organization']->id;
        $this->assertSame(["{$org}-page-home.bn.json", "{$org}-page-home.en.json", "{$org}-page-landing_eid.bn.json", "{$org}-page-landing_eid.en.json"], $files);
        $home = json_decode(File::get("{$this->dump}/{$org}-page-home.en.json"), true);
        $this->assertSame(['id', 'organization_id', 'kind', 'key', 'title'], array_keys($home['document']));
        $this->assertSame('en', $home['locale']);
        $this->assertSame('published', $home['payload']['document']['source']);
        $this->assertSame('Fresh sweets', $home['payload']['sections'][0]['columns'][0]['elements'][0]['props']['text']);
    }

    public function test_fails_and_names_a_live_version_that_no_longer_passes_the_save_rules(): void
    {
        $home = $this->page('home', 'Fresh sweets');
        $this->page('landing:eid', 'Eid offers');
        // An old live version with an element type this store no longer knows.
        $content = json_decode((string) DB::table('builder_versions')->where('document_id', $home)->value('content'), true);
        $content['sections'][0]['columns'][0]['elements'][0]['type'] = 'retired_widget';
        DB::table('builder_versions')->where('document_id', $home)->update(['content' => json_encode($content)]);

        $this->artisan('storefront:builder-check-live')
            ->expectsOutputToContain("page \"home\" ({$home}): save rules:")
            ->expectsOutputToContain('Checked 2 live document(s): 1 passed, 1 failed.')
            ->assertExitCode(1);
    }

    public function test_only_checks_the_organization_asked_for(): void
    {
        $this->page('home', 'Fresh sweets');

        $this->artisan('storefront:builder-check-live', ['--organization' => (string) Str::uuid7()])
            ->expectsOutputToContain('Checked 0 live document(s): 0 passed, 0 failed.')
            ->assertExitCode(0);
        $this->artisan('storefront:builder-check-live', ['--organization' => $this->t['organization']->id])
            ->expectsOutputToContain('Checked 1 live document(s): 1 passed, 0 failed.')
            ->assertExitCode(0);
    }
}
