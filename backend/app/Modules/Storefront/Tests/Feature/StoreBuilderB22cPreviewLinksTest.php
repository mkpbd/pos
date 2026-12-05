<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Date;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * B22c: "Preview on your phone" — share links of one builder document's draft: the URL per kind,
 * only the token's hash stored, 24 h expiry, revoke, at most 5 live links, the drafts of the
 * link's store (B23a: every page, not only the link's own; nothing cached), silent fallback, no-store /
 * noindex, permission, tenant isolation and an audit trail without the token.
 */
class StoreBuilderB22cPreviewLinksTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const STORE = 'http://berry.test/api/v1/store';

    /** @var array<string, mixed> */
    private array $t;

    private string $shell;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
        Date::setTestNow('2026-11-29T10:00:00+06:00');
        $this->t = $this->openStore('Berry Kids', 'berry.test');
        $this->shell = (string) tempnam(sys_get_temp_dir(), 'shell');
        file_put_contents($this->shell, '<!doctype html><html><head><title>Storefront</title></head><body><div id="root"></div></body></html>');
        config(['storefront.shell_path' => $this->shell]);
    }

    protected function tearDown(): void
    {
        @unlink($this->shell);
        parent::tearDown();
    }

    private function create(string $kind, string $key, string $title): string
    {
        return $this->postJson(self::DOCS, ['kind' => $kind, 'key' => $key, 'title' => $title])->assertCreated()->json('data.id');
    }

    /**
     * Saves a one-heading draft (and publishes it first with another heading when asked).
     */
    private function draft(string $id, string $heading, ?string $published = null): void
    {
        if ($published !== null) {
            $this->save($id, $published);
            $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
        }
        $this->save($id, $heading);
    }

    private function save(string $id, string $heading, string $kind = 'page'): void
    {
        $revision = $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.draft_revision');
        $elements = [['id' => 'e_head', 'type' => 'heading', 'props' => ['text' => $heading, 'level' => 2]]];
        if ($kind === 'product_layout') {
            $elements[] = ['id' => 'e_title', 'type' => 'product_title', 'props' => []];
        }
        $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => ['schema_version' => 1, 'sections' => [[
            'id' => 's_main', 'type' => 'section',
            'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => $elements]],
        ]]]])->assertOk();
    }

    /**
     * @return array{url: string, expires_at: string, token: string}
     */
    private function link(string $id): array
    {
        $data = $this->postJson(self::DOCS."/{$id}/preview-link")->assertCreated()->json('data');
        parse_str((string) parse_url($data['url'], PHP_URL_QUERY), $query);

        return $data + ['token' => $query['preview_token']];
    }

    /**
     * The heading of a render payload (null: none).
     *
     * @param  array<string, mixed>|null  $payload
     */
    private static function heading(?array $payload): ?string
    {
        return $payload['sections'][0]['columns'][0]['elements'][0]['props']['text'] ?? null;
    }

    private function page(string $slug, ?string $token = null): TestResponse
    {
        return $this->getJson(self::STORE."/builder/pages/{$slug}".($token === null ? '' : '?preview_token='.urlencode($token)));
    }

    private function bootstrap(?string $token = null): TestResponse
    {
        return $this->getJson(self::STORE.'/bootstrap'.($token === null ? '' : '?preview_token='.urlencode($token)))->assertOk();
    }

    public function test_create_returns_the_store_url_per_kind_and_stores_only_the_hash(): void
    {
        $unit = $this->t['unit']->id;
        $tee = $this->makeProduct($unit, 'Plain Tee', [['TEE', '300.00']], ['track_stock' => false]);
        $this->publish($tee['id']);
        $ids = [
            'home' => $this->create('page', 'home', 'Home'),
            'landing' => $this->create('page', 'landing:eid-sale', 'Eid sale'),
            'header' => $this->create('header', 'header', 'Header'),
            'shop_zone' => $this->create('zone', 'zone:listing.top', 'Above the shop'),
            'layout' => $this->create('product_layout', 'product_layout', 'Product page'),
        ];
        $expected = [
            'home' => 'http://berry.test/?preview=draft&preview_token=',
            'landing' => 'http://berry.test/p/eid-sale?preview=draft&preview_token=',
            'header' => 'http://berry.test/?preview=draft&preview_token=',
            'shop_zone' => 'http://berry.test/shop?preview=draft&preview_token=',
            'layout' => 'http://berry.test/product/plain-tee?preview=draft&preview_token=',
        ];
        foreach ($ids as $kind => $id) {
            $link = $this->link($id);
            $this->assertStringStartsWith($expected[$kind], $link['url'], $kind);
            $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]{43}$/', $link['token']);
            $this->assertSame(Date::now()->addHours(24)->toIso8601String(), $link['expires_at']);
            // Only the sha256 of the token is stored.
            $row = DB::table('builder_preview_links')->where('builder_document_id', $id)->first();
            $this->assertSame(hash('sha256', $link['token']), $row->token_hash);
            $this->assertStringNotContainsString($link['token'], json_encode($row, JSON_THROW_ON_ERROR));
            // Audited without the token or its hash.
            $audit = DB::table('audit_logs')->where('action', 'storefront.builder_preview_link_created')->where('subject_id', $id)->first();
            $this->assertNotNull($audit);
            $this->assertSame($this->t['admin']->id, $audit->user_id);
            $text = json_encode($audit, JSON_THROW_ON_ERROR);
            $this->assertStringNotContainsString($link['token'], $text);
            $this->assertStringNotContainsString($row->token_hash, $text);
        }

        // Nowhere to show it: a global section.
        $global = $this->postJson(self::DOCS, ['kind' => 'global', 'title' => 'Promo strip', 'context' => 'page'])->assertCreated()->json('data.id');
        $this->postJson(self::DOCS."/{$global}/preview-link")->assertUnprocessable()->assertJsonPath('error.code', 'PREVIEW_UNAVAILABLE');
        $this->assertDatabaseMissing('builder_preview_links', ['builder_document_id' => $global]);
    }

    public function test_a_link_shows_the_drafts_of_its_store_and_nothing_is_cached(): void
    {
        $home = $this->create('page', 'home', 'Home');
        $this->draft($home, 'Draft home', 'Live home');
        $landing = $this->create('page', 'landing:eid-sale', 'Eid sale');
        $this->draft($landing, 'Draft sale');
        $header = $this->create('header', 'header', 'Header');
        $this->draft($header, 'Draft header', 'Live header');
        $homeLink = $this->link($home)['token'];
        $landingLink = $this->link($landing)['token'];
        $headerLink = $this->link($header)['token'];
        $this->asVisitor();

        // The home page's link: its draft; B23a: the header's and the other pages' drafts too.
        $this->assertSame('Draft home', self::heading($this->page('home', $homeLink)->assertOk()->json('data')));
        $this->page('home', $homeLink)->assertJsonPath('data.document.source', 'draft');
        $this->bootstrap($homeLink)->assertJsonPath('data.builder.header.document.source', 'draft')
            ->assertJsonPath('data.builder.home', true)
            ->assertJsonMissingPath('data.theme_source');
        $this->assertSame('Draft sale', self::heading($this->page('eid-sale', $homeLink)->assertOk()->json('data')));

        // The header's link: the header's draft, and the home page's.
        $this->bootstrap($headerLink)->assertJsonPath('data.builder.header.document.source', 'draft');
        $this->assertSame('Draft home', self::heading($this->page('home', $headerLink)->assertOk()->json('data')));

        // A landing page never published opens with a link only (API and HTML shell).
        $this->assertSame('Draft sale', self::heading($this->page('eid-sale', $landingLink)->assertOk()->json('data')));
        $this->get('http://berry.test/p/eid-sale?preview=draft&preview_token='.$landingLink)->assertOk()
            ->assertSee('<title>Eid sale | Berry Kids</title>', false)
            ->assertSee('<meta name="robots" content="noindex', false)
            ->assertHeader('X-Robots-Tag', 'noindex');
        $this->get('http://berry.test/p/eid-sale')->assertNotFound();

        // Nothing a link showed was cached for shoppers.
        $this->page('eid-sale')->assertNotFound();
        $this->assertSame('Live home', self::heading($this->page('home')->assertOk()->json('data')));
        $this->bootstrap()->assertJsonPath('data.builder.header.document.source', 'published');
        // …and a cached published answer does not hide the draft from a link.
        $this->assertSame('Draft home', self::heading($this->page('home', $homeLink)->json('data')));
    }

    public function test_the_product_page_layout_previews_on_its_product(): void
    {
        $tee = $this->makeProduct($this->t['unit']->id, 'Plain Tee', [['TEE', '300.00']], ['track_stock' => false]);
        $this->publish($tee['id']);
        $layout = $this->create('product_layout', 'product_layout', 'Product page');
        $this->save($layout, 'Draft layout', 'product_layout');
        $token = $this->link($layout)['token'];
        $this->asVisitor();

        $this->assertNull($this->getJson(self::STORE.'/products/plain-tee')->assertOk()->json('data.layout'));
        $layoutPayload = $this->getJson(self::STORE.'/products/plain-tee?preview=draft&preview_token='.$token)->assertOk()->json('data.layout');
        $this->assertSame(['draft', 'Draft layout'], [$layoutPayload['document']['source'], self::heading($layoutPayload)]);
        $this->assertNull($this->getJson(self::STORE.'/products/plain-tee')->json('data.layout'), 'Not cached for shoppers.');
    }

    public function test_expired_revoked_wrong_store_and_unknown_tokens_fall_back_silently_with_no_store_headers(): void
    {
        $home = $this->create('page', 'home', 'Home');
        $this->draft($home, 'Draft home', 'Live home');
        $first = $this->link($home)['token'];
        // Another store's link of its own home page.
        $other = $this->openStore('Other Shop', 'other.test');
        $otherHome = $this->create('page', 'home', 'Other home');
        $this->draft($otherHome, 'Other draft', 'Other live');
        $foreign = $this->link($otherHome)['token'];
        $this->asVisitor();

        $valid = $this->page('home', $first)->assertOk()->assertHeader('X-Robots-Tag', 'noindex')->assertHeaderMissing('ETag');
        $this->assertStringContainsString('no-store', (string) $valid->headers->get('Cache-Control'));
        $this->assertSame('Draft home', self::heading($valid->json('data')));

        foreach (['unknown' => str_repeat('A', 43), 'malformed' => 'not-a-token', 'another store' => $foreign] as $case => $token) {
            $response = $this->page('home', $token)->assertOk()->assertHeader('X-Robots-Tag', 'noindex')->assertHeaderMissing('ETag');
            $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'), $case);
            $this->assertSame('Live home', self::heading($response->json('data')), $case);
        }
        $this->getJson(self::STORE.'/builder/pages/home?preview_token[]=x')->assertOk()->assertJsonPath('data.document.source', 'published');
        // The other store's link still works on its own store.
        $this->assertSame('Other draft', self::heading($this->getJson('http://other.test/api/v1/store/builder/pages/home?preview_token='.$foreign)->json('data')));

        // Expired after 24 hours.
        Date::setTestNow(Date::now()->addHours(24)->addSecond());
        $this->assertSame('Live home', self::heading($this->page('home', $first)->assertOk()->json('data')));

        // Revoked: "Stop all links" (the expired one is not counted).
        $this->actingAsUser($this->t['admin']);
        $second = $this->link($home)['token'];
        $third = $this->link($home)['token'];
        $this->deleteJson(self::DOCS."/{$home}/preview-links")->assertOk()->assertJsonPath('data.revoked', 2);
        $this->assertDatabaseHas('audit_logs', ['action' => 'storefront.builder_preview_links_revoked', 'subject_id' => $home]);
        $this->asVisitor();
        foreach ([$second, $third] as $token) {
            $this->assertSame('Live home', self::heading($this->page('home', $token)->json('data')));
        }
    }

    public function test_at_most_five_live_links_per_document_the_oldest_revoked_first(): void
    {
        $home = $this->create('page', 'home', 'Home');
        $this->draft($home, 'Draft home', 'Live home');
        $tokens = [];
        for ($i = 0; $i < 6; $i++) {
            Date::setTestNow(Date::now()->addMinute());
            $tokens[] = $this->link($home)['token'];
        }
        $this->assertSame(5, DB::table('builder_preview_links')->where('builder_document_id', $home)->whereNull('revoked_at')->count());
        $this->assertSame(1, DB::table('audit_logs')->where('action', 'storefront.builder_preview_link_created')->whereRaw("context->>'revoked_older' = '1'")->count());
        $this->asVisitor();
        $this->assertSame('Live home', self::heading($this->page('home', $tokens[0])->json('data')));
        foreach (array_slice($tokens, 1) as $token) {
            $this->assertSame('Draft home', self::heading($this->page('home', $token)->json('data')));
        }
    }

    public function test_links_need_storefront_manage_and_stay_in_their_store(): void
    {
        $home = $this->create('page', 'home', 'Home');
        $org = $this->t['organization'];

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier));
        $this->postJson(self::DOCS."/{$home}/preview-link")->assertForbidden();
        $this->deleteJson(self::DOCS."/{$home}/preview-links")->assertForbidden();
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::OnlineStoreManager));
        $this->postJson(self::DOCS."/{$home}/preview-link")->assertCreated();
        $this->asVisitor();
        $this->postJson(self::DOCS."/{$home}/preview-link")->assertUnauthorized();

        // Another organization's staff cannot create or stop links of this document.
        $other = $this->openStore('Other Shop', 'other.test');
        $this->postJson(self::DOCS."/{$home}/preview-link")->assertNotFound();
        $this->deleteJson(self::DOCS."/{$home}/preview-links")->assertNotFound();
        $this->assertSame(1, DB::table('builder_preview_links')->where('builder_document_id', $home)->whereNull('revoked_at')->count());
        $this->assertSame($org->id, DB::table('builder_preview_links')->where('builder_document_id', $home)->value('organization_id'));
        $this->assertNotSame($org->id, $other['organization']->id);
    }
}
