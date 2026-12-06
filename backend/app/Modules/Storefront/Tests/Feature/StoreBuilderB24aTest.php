<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * B24a: builder element links may call the shop (`tel:`) or jump to a section of the same page
 * (`#anchor`); they save, publish and reach the store unchanged. Nav menus keep site / http(s)
 * links only.
 */
class StoreBuilderB24aTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    protected function setUp(): void
    {
        parent::setUp();
        $this->openStore('Berry Kids', 'berry.test');
    }

    /**
     * @return array<string, mixed>
     */
    private static function content(string $buttonUrl, string $barUrl): array
    {
        return ['schema_version' => 1, 'sections' => [
            ['id' => 's_top', 'type' => 'section', 'props' => ['layout' => 'boxed', 'anchor' => null], 'columns' => [['id' => 'c_top', 'width' => ['base' => 100], 'elements' => [
                ['id' => 'e_call', 'type' => 'button', 'props' => ['label' => 'Call us', 'link' => ['url' => $buttonUrl], 'variant' => 'primary', 'size' => 'md', 'full_width' => false]],
                ['id' => 'e_head', 'type' => 'heading', 'props' => ['text' => 'Eid offer', 'level' => 2, 'link' => ['url' => '#order']]],
                ['id' => 'e_bar', 'type' => 'flash_sale_bar', 'props' => ['promotion_id' => null, 'title' => 'Offer ends in', 'text' => '', 'show_products' => false, 'product_limit' => 4, 'style' => 'card', 'button' => ['label' => 'Order now', 'url' => $barUrl]]],
            ]]]],
            ['id' => 's_order', 'type' => 'section', 'props' => ['layout' => 'boxed', 'anchor' => 'order'], 'columns' => [['id' => 'c_order', 'width' => ['base' => 100], 'elements' => [
                ['id' => 'e_note', 'type' => 'heading', 'props' => ['text' => 'Order here', 'level' => 2]],
            ]]]],
        ]];
    }

    private function save(string $id, string $buttonUrl, string $barUrl = '#order'): TestResponse
    {
        $revision = $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.draft_revision');

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => self::content($buttonUrl, $barUrl)]);
    }

    public function test_a_call_link_and_a_section_link_save_publish_and_reach_the_store(): void
    {
        $id = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'landing:eid-sale', 'title' => 'Eid sale'])->assertCreated()->json('data.id');

        $this->save($id, 'tel:+8801712345678')->assertOk()
            ->assertJsonPath('data.content.sections.0.columns.0.elements.0.props.link.url', 'tel:+8801712345678')
            ->assertJsonPath('data.content.sections.0.columns.0.elements.2.props.button.url', '#order');
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();

        // (The flash sale bar without a running promotion is left out of the store's payload.)
        $elements = $this->getJson('http://berry.test/api/v1/store/builder/pages/eid-sale')->assertOk()->json('data.sections.0.columns.0.elements');
        $this->assertSame('tel:+8801712345678', $elements[0]['props']['link']['url']);
        $this->assertSame('#order', $elements[1]['props']['link']['url']);
    }

    public function test_bad_call_and_section_links_are_refused(): void
    {
        $id = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'landing:eid-sale', 'title' => 'Eid sale'])->assertCreated()->json('data.id');

        foreach (['tel:call-me', 'tel:+12', '#Order Now', '#1st', 'javascript:alert(1)', '//evil.test'] as $url) {
            $errors = $this->save($id, $url)->assertUnprocessable()->assertJsonPath('error.code', 'DOCUMENT_INVALID')->json('error.details.errors');
            $this->assertContains('sections.0.columns.0.elements.0.props.link.url', array_column($errors, 'path'), $url);
        }
        $errors = $this->save($id, '/shop', 'tel:abc')->assertUnprocessable()->json('error.details.errors');
        $this->assertSame(['sections.0.columns.0.elements.2.props.button.url'], array_column($errors, 'path'));
    }

    public function test_nav_menus_still_refuse_call_and_section_links(): void
    {
        $menu = $this->postJson('/api/v1/storefront/menus', ['name' => 'Main', 'location' => 'main'])->assertCreated()->json('data.id');

        foreach (['tel:+8801712345678', '#order'] as $url) {
            $this->putJson("/api/v1/storefront/menus/{$menu}/items", ['items' => [['label' => 'x', 'url' => $url]]])->assertStatus(422);
        }
    }

    public function test_the_eid_landing_template_s_order_button_jumps_to_its_order_form(): void
    {
        $template = json_decode((string) file_get_contents(resource_path('builder-templates/landing-eid-sale.json')), true);
        $anchors = [];
        $urls = [];
        foreach ($template['sections'] as $section) {
            foreach ($section['columns'][0]['elements'] as $element) {
                if ($element['type'] === 'order_form') {
                    $anchors[] = $section['props']['anchor'] ?? null;
                }
                if ($element['type'] === 'flash_sale_bar') {
                    $urls[] = $element['props']['button']['url'];
                }
            }
        }
        $this->assertSame(['order'], $anchors);
        $this->assertSame(['#order'], $urls);
    }
}
