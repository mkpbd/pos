<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * PB5: a page's own preferred (canonical) address and nofollow in its search & sharing settings —
 * validation, the saved shape (keys only when set), the render payload, and the HTML shell's
 * canonical / og:url / hreflang / robots meta and X-Robots-Tag. PostgreSQL.
 */
class BuilderSeoCanonicalPb5Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private string $shell;

    protected function setUp(): void
    {
        parent::setUp();
        $this->shell = (string) tempnam(sys_get_temp_dir(), 'shell');
        file_put_contents($this->shell, '<!doctype html><html><head><title>Storefront</title></head><body><div id="root"></div></body></html>');
        config(['storefront.shell_path' => $this->shell]);
        $this->openStore('Berry Kids', 'berry.test');
    }

    protected function tearDown(): void
    {
        @unlink($this->shell);
        parent::tearDown();
    }

    /** @param  array<string, mixed>|null  $seo */
    private function save(string $id, ?array $seo): TestResponse
    {
        $revision = $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.draft_revision');
        $content = ['schema_version' => 1, 'sections' => [['id' => 's_main', 'type' => 'section', 'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => [['id' => 'e_h', 'type' => 'heading', 'props' => ['text' => 'Eid', 'level' => 2]]]]]]]];

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => $seo === null ? $content : ['seo' => $seo] + $content]);
    }

    private function landing(string $slug, array $seo): string
    {
        $id = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => "landing:{$slug}", 'title' => ucfirst($slug)])->assertCreated()->json('data.id');
        $this->save($id, $seo)->assertOk();
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();

        return $id;
    }

    public function test_nofollow_and_the_preferred_address_are_saved_only_when_set_and_checked(): void
    {
        $page = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'landing:eid', 'title' => 'Eid'])->json('data.id');

        $seo = $this->save($page, ['title' => 'Eid', 'noindex' => false, 'nofollow' => true, 'canonical' => '  https://brand.example/eid  '])->assertOk()->json('data.content.seo');
        $this->assertSame(['title', 'description', 'image', 'noindex', 'nofollow', 'canonical', 'translations'], array_keys($seo));
        $this->assertSame([true, 'https://brand.example/eid'], [$seo['nofollow'], $seo['canonical']]);

        // Off / blank: the keys are left out (pages saved before PB5 keep their shape).
        $seo = $this->save($page, ['title' => 'Eid', 'nofollow' => false, 'canonical' => '   '])->assertOk()->json('data.content.seo');
        $this->assertSame(['title', 'description', 'image', 'noindex', 'translations'], array_keys($seo));
        $this->assertSame('/p/eid', $this->save($page, ['canonical' => '/p/eid'])->assertOk()->json('data.content.seo.canonical'));

        foreach (['javascript:alert(1)', 'ftp://brand.example/x', '//evil.example/x', '/\\evil.example', 'p/eid', 'https://brand example/x', 'https://x.example/'.str_repeat('a', 2048)] as $bad) {
            $this->save($page, ['canonical' => $bad])->assertUnprocessable()->assertJsonPath('error.details.errors.0.path', 'seo.canonical');
        }
        $this->save($page, ['canonical' => ['https://x.example']])->assertUnprocessable()->assertJsonPath('error.details.errors.0.path', 'seo.canonical');
        $this->save($page, ['nofollow' => 'yes'])->assertUnprocessable()->assertJsonPath('error.details.errors.0.path', 'seo.nofollow');
    }

    public function test_the_shell_writes_the_preferred_address_and_nofollow(): void
    {
        $this->patchJson('/api/v1/storefront/settings', ['bangla_enabled' => true])->assertOk();
        $this->landing('eid', ['nofollow' => true, 'canonical' => 'https://brand.example/eid']);

        $payload = $this->getJson('http://berry.test/api/v1/store/builder/pages/eid')->assertOk()->json('data.document.seo');
        $this->assertSame([false, true, 'https://brand.example/eid'], [$payload['noindex'], $payload['nofollow'], $payload['canonical']]);

        $response = $this->get('http://berry.test/p/eid?lang=bn')->assertOk();
        $html = $response->getContent();
        $this->assertStringContainsString('<link rel="canonical" href="https://brand.example/eid">', $html);
        $this->assertStringContainsString('<meta property="og:url" content="https://brand.example/eid">', $html);
        $this->assertStringContainsString('<meta name="robots" content="nofollow">', $html);
        $this->assertStringNotContainsString('hreflang', $html, 'The page names another address: no language versions.');
        $response->assertHeader('X-Robots-Tag', 'nofollow');

        // A path on the store is made absolute; with noindex as well.
        $this->landing('copy', ['noindex' => true, 'nofollow' => true, 'canonical' => '/p/eid']);
        $copy = $this->get('http://berry.test/p/copy')->assertOk();
        $this->assertStringContainsString('<link rel="canonical" href="http://berry.test/p/eid">', $copy->getContent());
        $this->assertStringContainsString('<meta name="robots" content="noindex, nofollow">', $copy->getContent());
        $copy->assertHeader('X-Robots-Tag', 'noindex, nofollow');
    }

    public function test_pages_without_the_settings_are_unchanged(): void
    {
        $this->patchJson('/api/v1/storefront/settings', ['bangla_enabled' => true])->assertOk();
        $this->landing('plain', ['title' => 'Plain sale']);

        $payload = $this->getJson('http://berry.test/api/v1/store/builder/pages/plain')->json('data.document.seo');
        $this->assertSame([false, null], [$payload['nofollow'], $payload['canonical']]);
        $plain = $this->get('http://berry.test/p/plain')->assertOk();
        $html = $plain->getContent();
        $this->assertStringContainsString('<link rel="canonical" href="http://berry.test/p/plain">', $html);
        $this->assertStringContainsString('hreflang="bn"', $html);
        $this->assertStringNotContainsString('name="robots"', $html);
        $plain->assertHeader('X-Robots-Tag', 'all');

        // A page that is not found never takes another page's settings.
        $this->get('http://berry.test/p/missing')->assertNotFound()->assertHeader('X-Robots-Tag', 'noindex');
    }
}
