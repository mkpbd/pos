<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\AI\Tests\Support\InteractsWithAi;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * B24b: an inserted template never leaves dead links — links to pages, categories, brands or
 * products the store does not have go to the shop (and are reported); existing ones, section
 * links, call links and other organizations' pages are as they should be. The AI writer's
 * `only_current` translates just the texts the editor sends (the page-wide Bangla translate).
 */
class StoreBuilderB24bTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithAi, InteractsWithTenancy, RefreshDatabase;

    private const API = '/api/v1/storefront/builder';

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const WRITE = '/api/v1/storefront/builder/ai/write';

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

    private function page(string $slug): void
    {
        $this->postJson('/api/v1/cms/pages', ['slug' => $slug, 'title' => ucfirst($slug), 'status' => 'published'])->assertCreated();
    }

    private function revision(string $document): int
    {
        return $this->getJson(self::DOCS."/{$document}")->assertOk()->json('data.draft_revision');
    }

    private static function button(string $id, string $url): array
    {
        return ['id' => $id, 'type' => 'button', 'props' => ['label' => 'Go', 'link' => ['url' => $url], 'variant' => 'primary', 'size' => 'md', 'full_width' => false]];
    }

    private function instantiate(string $id): TestResponse
    {
        return $this->postJson(self::API."/templates/{$id}/instantiate", ['context' => 'page']);
    }

    /**
     * @param  list<array<string, mixed>>  $nodes
     * @return array<string, string> element id => link url
     */
    private static function links(array $nodes): array
    {
        $out = [];
        foreach ($nodes[0]['columns'][0]['elements'] as $element) {
            $out[$element['id']] = $element['props']['link']['url'] ?? null;
        }

        return $out;
    }

    public function test_an_own_template_insert_points_missing_pages_and_categories_to_the_shop(): void
    {
        $this->page('about-us');
        $toys = $this->category($this->t['organization'], 'Toys');
        $this->listCategory($toys, ['slug' => 'toys']);
        // Another organization's "contact" page is not this store's.
        $other = $this->openStore('Mango Mart', 'mango.test');
        $this->postJson('/api/v1/cms/pages', ['slug' => 'contact', 'title' => 'Contact', 'status' => 'published'])->assertCreated();
        $this->actingAsUser($this->t['admin']);

        $section = ['id' => 's_links', 'type' => 'section', 'columns' => [['id' => 'c_links', 'width' => ['base' => 100], 'elements' => [
            self::button('e_about', '/pages/about-us'),
            self::button('e_contact', '/pages/contact'),
            self::button('e_contact2', '/pages/contact?from=home'),
            self::button('e_toys', '/category/toys'),
            self::button('e_gone', '/category/no-such-thing'),
            self::button('e_brand', '/brand/nobody'),
            self::button('e_product', '/product/not-for-sale'),
            self::button('e_call', 'tel:+8801712345678'),
            self::button('e_anchor', '#order'),
            self::button('e_chat', 'https://wa.me/8801712345678'),
            self::button('e_shop', '/shop?sort=newest'),
        ]]]];
        $id = $this->postJson(self::API.'/templates', ['name' => 'Links', 'scope' => 'section', 'context' => 'page', 'section' => $section])->assertCreated()->json('data.id');

        $data = $this->instantiate($id)->assertOk()->json('data');
        // Fresh ids: compared in the template's element order.
        $this->assertSame([
            '/pages/about-us', '/shop', '/shop', '/category/toys', '/shop', '/shop', '/shop',
            'tel:+8801712345678', '#order', 'https://wa.me/8801712345678', '/shop?sort=newest',
        ], array_values(self::links($data['nodes'])));
        $this->assertSame([
            ['url' => '/pages/contact', 'to' => '/shop', 'count' => 1],
            ['url' => '/pages/contact?from=home', 'to' => '/shop', 'count' => 1],
            ['url' => '/category/no-such-thing', 'to' => '/shop', 'count' => 1],
            ['url' => '/brand/nobody', 'to' => '/shop', 'count' => 1],
            ['url' => '/product/not-for-sale', 'to' => '/shop', 'count' => 1],
        ], $data['repointed_links']);
        // The inserted sections save into a draft as they are.
        $home = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'home', 'title' => 'Home'])->assertCreated()->json('data.id');
        $this->putJson(self::DOCS."/{$home}/draft", ['revision' => $this->revision($home), 'content' => ['schema_version' => 1, 'sections' => $data['nodes']]])->assertOk();

        // This store's about page is not the other store's.
        $this->actingAsUser($other['admin']);
        $theirs = $this->instantiate('neutral-image-text')->assertOk()->json('data');
        $this->assertSame([['url' => '/pages/about-us', 'to' => '/shop', 'count' => 1]], $theirs['repointed_links']);
    }

    public function test_a_built_in_template_keeps_an_existing_page_link_and_repoints_a_missing_one(): void
    {
        // No about page yet: the "about us" link goes to the shop, and says so.
        $data = $this->instantiate('neutral-image-text')->assertOk()->json('data');
        $this->assertNotContains('/pages/about-us', self::allUrls($data['nodes']));
        $this->assertSame([['url' => '/pages/about-us', 'to' => '/shop', 'count' => 1]], $data['repointed_links']);

        // With the page: the link stays and nothing is reported.
        $this->page('about-us');
        $data = $this->instantiate('neutral-image-text')->assertOk()->json('data');
        $this->assertContains('/pages/about-us', self::allUrls($data['nodes']));
        $this->assertSame([], $data['repointed_links']);
    }

    /**
     * @param  array<array-key, mixed>  $value
     * @return list<string>
     */
    private static function allUrls(array $value): array
    {
        $out = [];
        array_walk_recursive($value, function (mixed $item, mixed $key) use (&$out) {
            if ($key === 'url' && is_string($item)) {
                $out[] = $item;
            }
        });

        return $out;
    }

    public function test_translate_only_current_sends_just_the_texts_without_bangla(): void
    {
        $page = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'landing:eid', 'title' => 'Eid'])->json('data.id');
        $this->putJson(self::DOCS."/{$page}/draft", ['revision' => $this->revision($page), 'content' => ['schema_version' => 1, 'sections' => [
            ['id' => 's_main', 'type' => 'section', 'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => [
                ['id' => 'e_title', 'type' => 'heading', 'props' => ['text' => 'Eid sale', 'level' => 2], 'translations' => ['bn' => ['text' => 'ঈদ সেল']]],
                ['id' => 'e_text', 'type' => 'text', 'props' => ['html' => '<p>Big savings.</p>']],
                ['id' => 'e_btn', 'type' => 'button', 'props' => ['label' => 'Shop', 'link' => ['url' => '/shop']]],
            ]]]],
        ]]])->assertOk();
        $fake = $this->fakeAi();
        $request = ['mode' => 'translate', 'document_id' => $page, 'node_id' => 's_main', 'language' => 'bn', 'current' => ['e_text' => ['html' => '<p>Big savings.</p>'], 'e_btn' => ['label' => 'Shop now']]];

        $fake->answer(json_encode(['texts' => ['e_text::html' => '<p>দারুণ ছাড়</p>', 'e_btn::label' => 'এখনই কিনুন', 'e_title::text' => 'no']], JSON_UNESCAPED_UNICODE));
        $data = $this->postJson(self::WRITE, $request + ['only_current' => true])->assertOk()->json('data');
        $this->assertSame(['e_text', 'e_btn'], array_keys($data['elements']));
        $this->assertSame('এখনই কিনুন', $data['elements']['e_btn']['label']);
        $sent = $fake->requests[0]['conversation']->messages[0]->text();
        $this->assertStringNotContainsString('e_title::text', $sent);
        $this->assertStringContainsString('"current":"Shop now"', $sent);

        // Without it, as before: every text of the section goes in.
        $fake->answer(json_encode(['texts' => ['e_text::html' => '<p>দারুণ ছাড়</p>']], JSON_UNESCAPED_UNICODE));
        $this->postJson(self::WRITE, $request)->assertOk();
        $this->assertStringContainsString('e_title::text', $fake->requests[1]['conversation']->messages[0]->text());

        // Only the given texts: none of them translatable → nothing to write.
        $this->postJson(self::WRITE, ['only_current' => true, 'current' => ['e_title' => []]] + $request)->assertStatus(422)->assertJsonPath('error.code', 'NO_TEXT_FIELDS');
        $this->postJson(self::WRITE, ['only_current' => 'maybe'] + $request)->assertUnprocessable()->assertJsonValidationErrors(['only_current'], 'error.details');
    }
}
