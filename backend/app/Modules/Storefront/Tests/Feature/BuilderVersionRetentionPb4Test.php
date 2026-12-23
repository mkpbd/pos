<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Application\Builder\Publishing\BuilderVersionRetention;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * PB4: after a publish the newest 50 published versions of a document stay, and every named one
 * and the live one; older versions are deleted and the removal is audited. Checkpoints, other
 * documents and other organizations are untouched; version numbers are never reused. The theme's
 * history follows the same rule. PostgreSQL.
 */
class BuilderVersionRetentionPb4Test extends TestCase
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

    private function page(string $key, string $text): string
    {
        $id = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => $key, 'title' => $text])->assertCreated()->json('data.id');
        $revision = $this->getJson(self::DOCS."/{$id}")->json('data.draft_revision');
        $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => ['schema_version' => 1, 'sections' => [['id' => 's_main', 'type' => 'section', 'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => [['id' => 'e_title', 'type' => 'heading', 'props' => ['text' => $text]]]]]]]]])->assertOk();

        return $id;
    }

    /** Published versions $from..$to straight in the table (an old page's history), with the first version's content. */
    private function history(string $documentId, int $from, int $to, ?string $organizationId = null): void
    {
        $content = DB::table('builder_versions')->where('document_id', $documentId)->orderBy('number')->value('content');
        $at = CarbonImmutable::now()->subDays(100);
        $rows = [];
        for ($n = $from; $n <= $to; $n++) {
            $rows[] = [
                'id' => (string) Str::uuid7(), 'organization_id' => $organizationId ?? $this->t['organization']->id, 'document_id' => $documentId,
                'kind' => 'version', 'number' => $n, 'schema_version' => 1, 'content' => $content,
                'published_at' => $at->addDays($n), 'created_at' => $at->addDays($n),
            ];
        }
        DB::table('builder_versions')->insert($rows);
    }

    /** @return list<int> */
    private function numbers(string $documentId): array
    {
        return DB::table('builder_versions')->where('document_id', $documentId)->where('kind', 'version')->orderBy('number')->pluck('number')->map(fn ($n) => (int) $n)->all();
    }

    private function versionId(string $documentId, int $number): string
    {
        return (string) DB::table('builder_versions')->where('document_id', $documentId)->where('kind', 'version')->where('number', $number)->value('id');
    }

    public function test_publishing_keeps_the_newest_fifty_and_every_named_version(): void
    {
        $this->assertSame(50, BuilderVersionRetention::KEEP);
        $home = $this->page('home', 'Home');
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk()->assertJsonPath('data.published.number', 1);
        $this->history($home, 2, 50);
        $v1 = $this->versionId($home, 1);
        $v3 = $this->versionId($home, 3);
        $v5 = $this->versionId($home, 5);
        $this->patchJson(self::DOCS."/{$home}/versions/{$v1}", ['name' => 'Launch'])->assertOk();
        $this->patchJson(self::DOCS."/{$home}/versions/{$v3}", ['name' => 'Eid look'])->assertOk();
        // A finished review that produced version 5, and a saved copy (not a version).
        $review = (string) Str::uuid7();
        DB::table('builder_reviews')->insert([
            'id' => $review, 'organization_id' => $this->t['organization']->id, 'document_id' => $home, 'status' => 'approved',
            'schema_version' => 1, 'content' => json_encode(['schema_version' => 1, 'sections' => []]), 'draft_revision' => 1,
            'version_id' => $v5, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $checkpoint = $this->postJson(self::DOCS."/{$home}/checkpoints")->assertCreated()->json('data.id');

        // 51 versions: the 51st newest is the named version 1 — nothing goes.
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk()->assertJsonPath('data.published.number', 51);
        $this->assertCount(51, $this->numbers($home));
        $this->assertDatabaseMissing('audit_logs', ['action' => 'storefront.builder_versions_pruned']);

        // 52: version 2 goes (1 is named).
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk()->assertJsonPath('data.published.number', 52);
        $this->assertSame([1, ...range(3, 52)], $this->numbers($home));
        $audit = DB::table('audit_logs')->where('action', 'storefront.builder_versions_pruned')->where('subject_id', $home)->first();
        $this->assertNotNull($audit);
        $this->assertEquals(['numbers' => [2], 'count' => 1], json_decode((string) $audit->old_values, true));
        $this->assertSame(['kept' => 50], json_decode((string) $audit->context, true));

        // 53: the 51st newest is the named version 3 — nothing goes. 54 and 55: versions 4 and 5.
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk();
        $this->assertSame(1, DB::table('audit_logs')->where('action', 'storefront.builder_versions_pruned')->count());
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk();
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk()->assertJsonPath('data.published.number', 55);
        $this->assertSame([1, 3, ...range(6, 55)], $this->numbers($home));

        // The review stays; its link to the removed version is cleared. The saved copy stays.
        $this->assertNull(DB::table('builder_reviews')->where('id', $review)->value('version_id'));
        $this->assertDatabaseHas('builder_versions', ['id' => $checkpoint, 'kind' => 'checkpoint']);
        // A removed version is gone from the API; named ones are still there.
        $this->postJson(self::DOCS."/{$home}/versions/{$v5}/restore")->assertNotFound();
        $this->getJson(self::DOCS."/{$home}/versions/{$v1}/render")->assertOk();
        $listed = array_column($this->getJson(self::DOCS."/{$home}/versions")->assertOk()->json('data'), 'number');
        $this->assertNotContains(5, $listed);
        $this->assertContains(1, $listed);

        // The activity says what happened.
        $summaries = array_column($this->getJson(self::DOCS."/{$home}/activity?limit=50")->assertOk()->json('data'), 'summary');
        $this->assertContains('Removed an old published version (the newest 50 and every named version are kept)', $summaries);
    }

    public function test_a_long_history_is_cut_at_once_and_only_for_the_published_document(): void
    {
        $home = $this->page('home', 'Home');
        $sale = $this->page('landing:sale', 'Sale');
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk();
        $this->postJson(self::DOCS."/{$sale}/publish")->assertOk();
        $this->history($home, 2, 120);
        $this->history($sale, 2, 70);

        // Another organization's page with a long history.
        $other = $this->openStore('Other Shop', 'other.test');
        $theirs = $this->page('home', 'Theirs');
        $this->postJson(self::DOCS."/{$theirs}/publish")->assertOk();
        $this->history($theirs, 2, 80, $other['organization']->id);

        $this->actingAsUser($this->t['admin']);
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk()->assertJsonPath('data.published.number', 121);
        $this->assertSame(range(72, 121), $this->numbers($home));
        $audit = json_decode((string) DB::table('audit_logs')->where('action', 'storefront.builder_versions_pruned')->value('old_values'), true);
        $this->assertSame(71, $audit['count']);
        $this->assertSame(range(1, 71), $audit['numbers']);

        // Untouched until they are published.
        $this->assertCount(70, $this->numbers($sale));
        $this->assertCount(80, $this->numbers($theirs));
        // Numbers are not reused.
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk()->assertJsonPath('data.published.number', 122);
        $this->assertSame(range(73, 122), $this->numbers($home));
    }

    public function test_the_theme_history_keeps_the_newest_fifty(): void
    {
        $this->postJson('/api/v1/storefront/theme/presets/vegan/apply')->assertOk();
        $this->postJson('/api/v1/storefront/theme/publish')->assertOk();
        $theme = (string) DB::table('builder_documents')->where('organization_id', $this->t['organization']->id)->where('kind', 'theme')->value('id');
        $this->assertSame([1, 2], $this->numbers($theme));
        $this->history($theme, 3, 51);

        $this->postJson('/api/v1/storefront/theme/presets/kids/apply')->assertOk();
        $this->postJson('/api/v1/storefront/theme/publish')->assertOk();
        $this->assertSame(range(3, 52), $this->numbers($theme));
        $this->assertDatabaseHas('audit_logs', ['action' => 'storefront.theme_versions_pruned', 'subject_id' => $theme]);
        $this->assertCount(50, $this->getJson('/api/v1/storefront/theme/versions')->assertOk()->json('data'));
    }
}
