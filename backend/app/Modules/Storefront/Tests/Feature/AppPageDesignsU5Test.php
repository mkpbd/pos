<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\AppPages;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * U5: pages with a form or with columns side by side. A new design has the page's own columns and
 * width; an input can have a help text of its own and take another part of its row, and one the
 * page needs stays.
 */
class AppPageDesignsU5Test extends TestCase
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

    private function start(string $page): string
    {
        return $this->postJson(self::DOCS, ['kind' => 'app', 'key' => 'app:'.$page, 'title' => $page, 'from' => 'starter'])->assertCreated()->json('data.id');
    }

    /** @return array<string, mixed> */
    private function content(string $id): array
    {
        return $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.content');
    }

    /** @param  array<string, mixed>  $content */
    private function save(string $id, array $content): TestResponse
    {
        $revision = $this->inTenant($this->t['organization'], fn () => BuilderDocument::query()->findOrFail($id)->draft_revision);

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => $content]);
    }

    /**
     * The parts of some elements, and the space below each.
     *
     * @param  list<array<string, mixed>>  $elements
     * @return array<string, ?string>
     */
    private function parts(array $elements): array
    {
        $found = [];
        foreach ($elements as $element) {
            $found[explode(':', $element['props']['part'])[1]] = $element['style']['base']['spacing']['margin']['bottom'] ?? null;
        }

        return $found;
    }

    /** The editor takes a page apart the same way: app-parts-edit.test.ts, "a page with columns side by side". */
    public function test_a_new_design_has_the_columns_and_the_width_of_the_page(): void
    {
        $id = $this->start('sales.sale');
        $content = $this->content($id);
        $column = $content['sections'][0]['columns'][0];
        $this->assertEquals(['size' => ['max_width' => '64rem'], 'spacing' => ['margin' => ['left' => 'auto', 'right' => 'auto']]], $column['style']['base']);
        $this->assertSame(['app_part', 'app_part', 'app_part', 'inner_row', 'app_part', 'app_part', 'app_part', 'app_part'], array_column($column['elements'], 'type'));
        $row = $column['elements'][3];
        $this->assertSame('8px', $row['style']['base']['spacing']['margin']['bottom']);
        $this->assertEquals([['base' => 50], ['base' => 50]], array_column($row['columns'], 'width'));
        $this->assertSame([['payments' => null], ['totals' => null]], array_map(fn (array $side) => $this->parts($side['elements']), $row['columns']));

        $editor = $this->content($this->start('content.pages.page'))['sections'][0]['columns'][0];
        $this->assertSame([], (array) $editor['style']);
        [$header, $row] = $editor['elements'];
        $this->assertSame(['header' => '8px'], $this->parts([$header]));
        $this->assertEquals([['base' => 70, 'tablet' => 100], ['base' => 30, 'tablet' => 100]], array_column($row['columns'], 'width'));
        $this->assertSame(['publishing' => '8px', 'seo' => '8px', 'css' => '8px', 'design' => '8px', 'delete' => null], $this->parts($row['columns'][1]['elements']));

        // It can be published as it is, and saving it again changes nothing.
        $this->assertEquals($content, $this->save($id, $content)->assertOk()->json('data.content'));
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
        $this->getJson('/api/v1/app-designs/sales.sale')->assertOk()->assertJsonPath('data.sections.0.columns.0.elements.3.columns.1.elements.0.props.part', 'sales.sale:totals');
    }

    /** U6: cards that are narrower than their page, and the inputs of a settings page. */
    public function test_a_part_starts_as_narrow_as_the_page_has_it(): void
    {
        $id = $this->start('purchasing.settings');
        $content = $this->content($id);
        $elements = $content['sections'][0]['columns'][0]['elements'];
        $this->assertSame(['purchasing.settings:header', 'purchasing.settings:tabs', 'purchasing.settings:approval', 'purchasing.settings:branch_limits'], array_column(array_column($elements, 'props'), 'part'));
        $this->assertEquals([
            ['spacing' => ['margin' => ['bottom' => '8px']]],
            ['spacing' => ['margin' => ['bottom' => '8px']]],
            ['size' => ['max_width' => '48rem'], 'spacing' => ['margin' => ['bottom' => '8px']]],
            ['size' => ['max_width' => '48rem']],
        ], array_map(fn (array $element) => $element['style']['base'], $elements));

        // A switch can be left out; a limit the form cannot do without, and the card itself, cannot.
        $leaveOut = function (string $field) use ($content): array {
            $fields = &$content['sections'][0]['columns'][0]['elements'][2]['props']['fields'];
            $fields = array_map(fn (array $entry) => $entry['id'] === $field ? ['hidden' => true] + $entry : $entry, $fields);

            return $content;
        };
        $this->save($id, $leaveOut('manager_limit'))->assertStatus(422);
        $this->save($id, $leaveOut('inspection_required'))->assertOk();
        $without = $content;
        array_splice($without['sections'][0]['columns'][0]['elements'], 2, 1);
        $this->save($id, $without);
        $this->postJson(self::DOCS."/{$id}/publish")->assertStatus(422);
        $this->assertEquals($content, $this->save($id, $content)->assertOk()->json('data.content'));
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
    }

    public function test_every_page_with_columns_holds_each_of_its_parts_once(): void
    {
        $pages = array_filter(AppPages::all(), fn (array $page) => isset($page['layout']));
        $this->assertGreaterThanOrEqual(3, count($pages));
        foreach ($pages as $id => $page) {
            $placed = [];
            foreach ($page['layout']['parts'] as $entry) {
                foreach (is_string($entry) ? [['parts' => [$entry]]] : $entry as $column) {
                    array_push($placed, ...$column['parts']);
                }
                if (! is_string($entry)) {
                    $this->assertEqualsWithDelta(100, array_sum(array_column(array_column($entry, 'width'), 'base')), 0.001, $id);
                }
            }
            sort($placed);
            $parts = array_keys(array_filter($page['parts'], fn (array $part) => ! ($part['whole'] ?? false)));
            sort($parts);
            $this->assertSame($parts, $placed, $id);
            // As a design it is right as it is, and has all the page needs.
            $clean = BuilderDocumentSchema::normalize(AppPages::starter($id), AppPages::PREFIX.$id);
            $this->assertSame([], BuilderDocumentSchema::appPartErrors($clean, $id), $id);
        }
    }

    public function test_an_input_takes_a_help_text_and_another_part_of_its_row(): void
    {
        $id = $this->start('content.pages.page');
        $content = $this->content($id);
        $text = &$content['sections'][0]['columns'][0]['elements'][1]['columns'][0]['elements'][0];
        $fields = array_column($text['props']['fields'], null, 'id');
        $fields['title'] = ['label' => 'Name', 'help' => 'Short and clear', 'span' => 'half'] + $fields['title'];
        // Its help text is live (the address of the page), so it has none of its own.
        $fields['slug'] = ['help' => 'Never mind', 'span' => 'third'] + $fields['slug'];
        // No input: words only.
        $fields['required_note'] = ['help' => 'Nor this', 'span' => 'half', 'hidden' => true] + $fields['required_note'];
        $text['props']['fields'] = array_values($fields);
        $text['translations'] = ['bn' => ['fields.title.help' => 'ছোট ও স্পষ্ট']];

        $saved = $this->save($id, $content)->assertOk()->json('data.content');
        $stored = array_column($saved['sections'][0]['columns'][0]['elements'][1]['columns'][0]['elements'][0]['props']['fields'], null, 'id');
        $this->assertEquals(['id' => 'title', 'label' => 'Name', 'hidden' => false, 'width' => null, 'help' => 'Short and clear', 'span' => 'half'], $stored['title']);
        $this->assertEquals(['id' => 'slug', 'label' => '', 'hidden' => false, 'width' => null, 'span' => 'third'], $stored['slug']);
        $this->assertEquals(['id' => 'required_note', 'label' => '', 'hidden' => true, 'width' => null], $stored['required_note']);
        // What the design says nothing about has neither.
        $this->assertSame(['id', 'label', 'hidden', 'width'], array_keys($stored['body_html']));
        $this->assertEquals($saved, $this->save($id, $saved)->assertOk()->json('data.content'));

        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
        foreach (['en' => 'Short and clear', 'bn' => 'ছোট ও স্পষ্ট'] as $locale => $help) {
            $live = $this->getJson("/api/v1/app-designs/content.pages.page?lang={$locale}")->assertOk()->json('data.sections.0.columns.0.elements.1.columns.0.elements.0.props.fields');
            $this->assertSame($help, array_column($live, null, 'id')['title']['help'], $locale);
        }

        // What the page needs stays, and a width or a text is one of those there are.
        $refused = function (string $field, array $change) use ($id, $saved): string {
            $fields = &$saved['sections'][0]['columns'][0]['elements'][1]['columns'][0]['elements'][0]['props']['fields'];
            $fields = array_map(fn (array $entry) => $entry['id'] === $field ? $change + $entry : $entry, $fields);

            return $this->save($id, $saved)->assertStatus(422)->json('error.details.errors.0.message');
        };
        $this->assertSame('"Title" cannot be hidden: the page needs it.', $refused('title', ['hidden' => true]));
        $refused('title', ['span' => 'quarter']);
        $refused('title', ['help' => str_repeat('x', 301)]);
    }

    /**
     * What the server asks for when a form is sent empty has to show on a designed page, or nobody
     * could save there: its input is needed, and stands in a part that is needed.
     */
    public function test_what_a_form_has_to_send_cannot_be_left_out(): void
    {
        $product = $this->makeProduct($this->t['unit']->id, 'Rice', [['R-1', '80.00']])['id'];
        // page => [where its form is sent; what has no input of its own => the part it stands in, or null: it always has a value]
        $forms = [
            'products.new' => ['POST', 'products', ['type' => null, 'variants' => 'price']],
            'products.product' => ['POST', 'products', ['type' => null, 'variants' => 'variants']],
            'products.product.online-store' => ['PUT', "online-catalog/products/{$product}", ['is_featured' => null]],
            'promotions.new' => ['POST', 'promotions', []],
            'promotions.promotion' => ['POST', 'promotions', []],
            'purchasing.orders.new' => ['POST', 'purchasing/orders', ['lines' => 'items']],
            'purchasing.orders.order' => ['POST', 'purchasing/orders', ['lines' => 'items']],
            'purchasing.requisitions.new' => ['POST', 'purchasing/requisitions', ['lines' => 'items']],
            'purchasing.requisitions.requisition' => ['POST', 'purchasing/requisitions', ['lines' => 'items']],
            'purchasing.rfqs.new' => ['POST', 'purchasing/rfqs', ['lines' => 'items']],
            'purchasing.rfqs.rfq' => ['POST', 'purchasing/rfqs', ['lines' => 'items']],
            'imports.new' => ['POST', 'imports', ['type' => 'type']],
            'marketing.newsletter.campaign' => ['POST', 'newsletter/campaigns', []],
            'content.blog.new' => ['POST', 'cms/blog-posts', []],
            'content.blog.post' => ['POST', 'cms/blog-posts', []],
            'content.pages.new' => ['POST', 'cms/pages', []],
            'content.pages.page' => ['POST', 'cms/pages', []],
        ];
        foreach ($forms as $page => [$method, $path, $others]) {
            $parts = array_filter(AppPages::find($page)['parts'], fn (array $part) => $part['required']);
            $needed = array_merge(...array_map(fn (array $part) => array_column(array_filter($part['fields'] ?? [], fn (array $field) => $field['required']), 'id'), array_values($parts)));
            $asked = array_keys($this->json($method, "/api/v1/{$path}", [])->assertStatus(422)->json('error.details'));
            $this->assertNotSame([], $asked, $page);
            foreach ($asked as $name) {
                if (array_key_exists($name, $others)) {
                    $this->assertTrue($others[$name] === null || isset($parts[$others[$name]]), "{$page}: the part with \"{$name}\" can be left out");
                } else {
                    $this->assertContains($name, $needed, "{$page}: \"{$name}\" can be left out");
                }
            }
        }
    }
}
