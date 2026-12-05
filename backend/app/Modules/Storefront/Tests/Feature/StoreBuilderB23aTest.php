<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Reviews\Application\Contracts\ReviewShowcase;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Date;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * B23a: page builder rough edges — a phone preview link follows the shopper to every draft page
 * of its store (never another store's; canonical / og:url without the token; expiry and "Stop all
 * links" kept), version restore re-checks the custom HTML permission like a draft save, and the
 * canvas's product page widgets (related, recently viewed samples, reviews) for the preview product.
 */
class StoreBuilderB23aTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const WIDGETS = '/api/v1/storefront/builder/preview-product';

    private const STORE = 'http://berry.test/api/v1/store';

    /** @var array<string, mixed> */
    private array $t;

    private string $shell;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
        Date::setTestNow('2026-12-05T10:00:00+06:00');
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
     * @param  list<array<string, mixed>>  $elements
     */
    private function save(string $id, array $elements): TestResponse
    {
        $revision = $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.draft_revision');

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => ['schema_version' => 1, 'sections' => [[
            'id' => 's_main', 'type' => 'section',
            'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => $elements]],
        ]]]]);
    }

    /**
     * @return array<string, mixed>
     */
    private static function heading(string $text, string $id = 'e_head'): array
    {
        return ['id' => $id, 'type' => 'heading', 'props' => ['text' => $text, 'level' => 2]];
    }

    /**
     * A one-heading draft (published first with another heading when asked).
     */
    private function draft(string $id, string $text, ?string $published = null): void
    {
        if ($published !== null) {
            $this->save($id, [self::heading($published)])->assertOk();
            $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
        }
        $this->save($id, [self::heading($text)])->assertOk();
    }

    private function token(string $id): string
    {
        $url = $this->postJson(self::DOCS."/{$id}/preview-link")->assertCreated()->json('data.url');
        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);

        return $query['preview_token'];
    }

    /**
     * @param  array<string, mixed>|null  $payload
     */
    private static function text(?array $payload): ?string
    {
        return $payload['sections'][0]['columns'][0]['elements'][0]['props']['text'] ?? null;
    }

    private function page(string $host, string $slug, ?string $token = null): TestResponse
    {
        return $this->getJson("http://{$host}/api/v1/store/builder/pages/{$slug}".($token === null ? '' : '?preview_token='.urlencode($token)));
    }

    public function test_a_phone_preview_link_follows_the_shopper_to_every_draft_page_of_its_store_only(): void
    {
        $tee = $this->makeProduct($this->t['unit']->id, 'Plain Tee', [['TEE', '300.00']], ['track_stock' => false]);
        $this->publish($tee['id']);
        $home = $this->create('page', 'home', 'Home');
        $this->draft($home, 'Draft home', 'Live home');
        $this->draft($this->create('page', 'landing:eid-sale', 'Eid sale'), 'Draft sale');
        $this->draft($this->create('header', 'header', 'Header'), 'Draft header', 'Live header');
        $layout = $this->create('product_layout', 'product_layout', 'Product page');
        $this->save($layout, [self::heading('Draft layout'), ['id' => 'e_title', 'type' => 'product_title', 'props' => []]])->assertOk();
        $token = $this->token($home);

        $other = $this->openStore('Other Shop', 'other.test');
        $otherHome = $this->create('page', 'home', 'Other home');
        $this->draft($otherHome, 'Other draft', 'Other live');
        $this->draft($this->create('page', 'landing:other-sale', 'Other sale'), 'Other sale draft');
        $foreign = $this->token($otherHome);
        $this->asVisitor();

        // The home page's link opens every draft page of its store: a landing page never
        // published, the header, the product page layout.
        $this->assertSame('Draft sale', self::text($this->page('berry.test', 'eid-sale', $token)->assertOk()->json('data')));
        $this->getJson(self::STORE.'/bootstrap?preview_token='.$token)->assertOk()->assertJsonPath('data.builder.header.document.source', 'draft');
        $layoutPayload = $this->getJson(self::STORE.'/products/plain-tee?preview_token='.$token)->assertOk()->json('data.layout');
        $this->assertSame(['draft', 'Draft layout'], [$layoutPayload['document']['source'], self::text($layoutPayload)]);

        // The shell of such a page: noindex, and canonical / og:url without the token.
        $shell = $this->get('http://berry.test/p/eid-sale?preview_token='.$token)->assertOk()
            ->assertHeader('X-Robots-Tag', 'noindex')
            ->assertSee('<link rel="canonical" href="http://berry.test/p/eid-sale">', false)
            ->assertSee('<meta property="og:url" content="http://berry.test/p/eid-sale">', false)
            ->assertSee('<meta name="robots" content="noindex', false);
        $this->assertStringNotContainsString($token, (string) $shell->getContent());

        // Never another store's drafts: this store's token on the other store, and the other way round.
        $this->assertSame('Other live', self::text($this->page('other.test', 'home', $token)->assertOk()->json('data')));
        $this->page('other.test', 'other-sale', $token)->assertNotFound();
        $this->assertSame('Live home', self::text($this->page('berry.test', 'home', $foreign)->assertOk()->json('data')));
        $this->page('berry.test', 'eid-sale', $foreign)->assertNotFound();
        $this->getJson(self::STORE.'/bootstrap?preview_token='.$foreign)->assertOk()->assertJsonPath('data.builder.header.document.source', 'published');
        // The other store's link opens its own drafts there.
        $this->assertSame('Other sale draft', self::text($this->page('other.test', 'other-sale', $foreign)->assertOk()->json('data')));

        // Shoppers without the link: the published store, nothing cached from the link.
        $this->page('berry.test', 'eid-sale')->assertNotFound();
        $this->assertNull($this->getJson(self::STORE.'/products/plain-tee')->assertOk()->json('data.layout'));
        $this->getJson(self::STORE.'/bootstrap')->assertOk()->assertJsonPath('data.builder.header.document.source', 'published');

        // "Stop all links" stops the whole store's drafts; so does the 24 h expiry.
        $this->actingAsUser($this->t['admin']);
        $second = $this->token($home);
        $this->deleteJson(self::DOCS."/{$home}/preview-links")->assertOk()->assertJsonPath('data.revoked', 2);
        $this->asVisitor();
        $this->page('berry.test', 'eid-sale', $token)->assertNotFound();
        $this->page('berry.test', 'eid-sale', $second)->assertNotFound();
        $this->assertSame('Other sale draft', self::text($this->page('other.test', 'other-sale', $foreign)->json('data')));
        Date::setTestNow(Date::now()->addHours(24)->addSecond());
        $this->page('other.test', 'other-sale', $foreign)->assertNotFound();
        $this->assertNotSame($this->t['organization']->id, $other['organization']->id);
    }

    public function test_restoring_a_version_rechecks_the_custom_html_permission_like_saving_a_draft(): void
    {
        $home = $this->create('page', 'home', 'Home');
        $html = ['id' => 'e_html', 'type' => 'custom_html', 'props' => ['html' => '<p>Opening hours</p>']];
        $this->save($home, [self::heading('Welcome'), $html])->assertOk();
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk();
        $withHtml = $this->getJson(self::DOCS."/{$home}/versions")->assertOk()->json('data.0.id');
        // The admin removes the custom HTML and publishes again.
        $this->save($home, [self::heading('Welcome back')])->assertOk();
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk();
        $withoutHtml = $this->getJson(self::DOCS."/{$home}/versions")->assertOk()->json('data.0.id');
        $this->assertNotSame($withHtml, $withoutHtml);

        $manager = $this->createUserWithRole($this->t['organization'], SystemRole::OnlineStoreManager);
        $this->assertFalse($manager->can('storefront.custom_html'));
        $this->actingAsUser($manager);
        $revision = $this->getJson(self::DOCS."/{$home}")->json('data.draft_revision');

        // Bringing custom HTML back is adding it: 403 naming the node, nothing restored.
        $this->postJson(self::DOCS."/{$home}/versions/{$withHtml}/restore")
            ->assertForbidden()
            ->assertJsonPath('error.code', 'CUSTOM_HTML_FORBIDDEN')
            ->assertJsonPath('error.details.errors.0.node_id', 'e_html')
            ->assertJsonPath('error.details.errors.0.code', 'CUSTOM_HTML_FORBIDDEN');
        $after = $this->getJson(self::DOCS."/{$home}")->json('data');
        $this->assertSame($revision, $after['draft_revision']);
        $this->assertSame('Welcome back', self::text($after['content']));
        $this->assertDatabaseMissing('audit_logs', ['action' => 'storefront.builder_restored']);

        // A version without custom HTML restores.
        $this->postJson(self::DOCS."/{$home}/versions/{$withoutHtml}/restore")->assertOk();

        // With the permission (the admin), it restores; then the manager may restore a version
        // that lacks it (deleting it) or has the very same HTML.
        $this->actingAsUser($this->t['admin']);
        $this->postJson(self::DOCS."/{$home}/versions/{$withHtml}/restore")->assertOk()
            ->assertJsonPath('data.content.sections.0.columns.0.elements.1.id', 'e_html');
        $this->actingAsUser($manager);
        $this->postJson(self::DOCS."/{$home}/versions/{$withHtml}/restore")->assertOk();
        $this->postJson(self::DOCS."/{$home}/versions/{$withoutHtml}/restore")->assertOk();
        $this->assertDatabaseHas('audit_logs', ['action' => 'storefront.builder_restored']);
    }

    public function test_the_canvas_gets_the_product_page_widgets_of_its_preview_product(): void
    {
        $category = $this->category($this->t['organization'], 'Tees');
        $products = [];
        foreach (['Plain Tee' => 'TEE', 'Stripe Tee' => 'STR', 'Polo Tee' => 'POLO'] as $name => $sku) {
            $products[$sku] = $this->makeProduct($this->t['unit']->id, $name, [[$sku, '300.00']], ['track_stock' => false, 'category_id' => $category]);
            $this->publish($products[$sku]['id']);
            $this->travel(1)->minutes();
        }
        $draftOnly = $this->makeProduct($this->t['unit']->id, 'Secret Tee', [['SEC', '300.00']], ['track_stock' => false, 'category_id' => $category]);
        $this->publish($draftOnly['id'], ['is_published' => false]);
        $this->app->instance(ReviewShowcase::class, new class implements ReviewShowcase
        {
            public array $asked = [];

            public function approved(array $productIds, int $minRating, string $order, int $limit, int $bodyMax): array
            {
                $this->asked[] = [$productIds, $minRating, $order, $limit];

                return [['id' => 'r1', 'product_id' => $productIds[0], 'author' => 'Rina A.', 'rating' => 5, 'title' => 'Soft', 'body' => 'Wears it every day.', 'created_at' => '2026-12-01T10:00:00+06:00']];
            }

            public function ratingCounts(array $productIds): array
            {
                return ['1' => 0, '2' => 0, '3' => 1, '4' => 0, '5' => 2];
            }
        });

        // Related: what the store answers for the product (same data), and for a product not on sale yet.
        $related = $this->getJson(self::WIDGETS.'/related?slug=plain-tee&lang=en')->assertOk()->assertHeader('Cache-Control', 'no-store, private')->json('data');
        $this->assertSame(['related', 'frequently_bought', 'frequently_bought_source'], array_keys($related));
        $this->asVisitor();
        $store = $this->getJson(self::STORE.'/products/plain-tee/related')->assertOk()->json('data');
        $this->actingAsUser($this->t['admin']);
        $this->assertSame(array_column($store['related'], 'slug'), array_column($related['related'], 'slug'));
        $this->assertNotEmpty($related['related']);
        $this->getJson(self::WIDGETS.'/related?slug=secret-tee')->assertOk()->assertJsonStructure(['data' => ['related', 'frequently_bought']]);
        $this->getJson(self::WIDGETS.'/related?slug=nope')->assertNotFound();
        $this->getJson(self::WIDGETS.'/related')->assertUnprocessable();

        // Recently viewed: sample products (the newest live ones), never the product itself.
        $sample = $this->getJson(self::WIDGETS.'/recently-viewed?slug=polo-tee')->assertOk()->json('data');
        $this->assertTrue($sample['sample']);
        $slugs = array_column($sample['products'], 'slug');
        $this->assertNotContains('polo-tee', $slugs);
        $this->assertNotContains('secret-tee', $slugs);
        $this->assertEqualsCanonicalizing(['plain-tee', 'stripe-tee'], $slugs);

        // Reviews: the first page (newest) and the summary, as the store's reviews part reads them.
        $reviews = $this->getJson(self::WIDGETS.'/reviews?product='.$products['TEE']['id'])->assertOk()->json('data');
        $this->assertSame([['id' => 'r1', 'rating' => 5, 'title' => 'Soft', 'body' => 'Wears it every day.', 'author' => 'Rina A.', 'created_at' => '2026-12-01T10:00:00+06:00', 'verified' => true]], $reviews['data']);
        $this->assertSame(['average' => '4.3', 'count' => 3, 'distribution' => ['1' => 0, '2' => 0, '3' => 1, '4' => 0, '5' => 2]], $reviews['summary']);
        $this->assertSame([[[$products['TEE']['id']], 1, 'latest', 10]], app(ReviewShowcase::class)->asked);
        $this->getJson(self::WIDGETS.'/reviews?product=not-a-uuid')->assertUnprocessable();
        $this->getJson(self::WIDGETS.'/other?slug=plain-tee')->assertNotFound();

        // Another organization's products are unknown here; visitors get nothing.
        $other = $this->openStore('Other Shop', 'other.test');
        $this->getJson(self::WIDGETS.'/related?slug=plain-tee')->assertNotFound();
        $this->getJson(self::WIDGETS.'/reviews?product='.$products['TEE']['id'])->assertNotFound();
        $this->assertNotSame($this->t['organization']->id, $other['organization']->id);
        $this->asVisitor();
        $this->getJson(self::WIDGETS.'/related?slug=plain-tee')->assertUnauthorized();
    }
}
