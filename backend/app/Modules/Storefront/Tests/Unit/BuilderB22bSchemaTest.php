<?php

namespace App\Modules\Storefront\Tests\Unit;

use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use Tests\TestCase;

/**
 * B22b (the product page layout): context `product` for `product_layout` keys, the product
 * elements (only there; defaults and props checks), one buy block, the document's
 * `quick_buy_bar`, and the registry.
 */
class BuilderB22bSchemaTest extends TestCase
{
    /**
     * @param  list<array<string, mixed>>  $elements
     * @return array<string, mixed>
     */
    private function doc(array $elements, array $extra = []): array
    {
        return $extra + ['schema_version' => 1, 'sections' => [[
            'id' => 's_one', 'type' => 'section',
            'columns' => [['id' => 'c_one', 'width' => ['base' => 100], 'elements' => $elements]],
        ]]];
    }

    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    private function el(string $id, string $type, array $props = []): array
    {
        return ['id' => $id, 'type' => $type, 'props' => $props];
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function errors(array $document, string $context = 'product'): array
    {
        try {
            BuilderDocumentSchema::normalize($document, $context);
        } catch (InvalidBuilderDocument $e) {
            return $e->errors;
        }
        $this->fail('The document was accepted.');
    }

    public function test_product_layout_keys_are_validated_in_the_product_context(): void
    {
        $uuid = '0b9c8a52-1f3e-4b6a-9d2c-6f7e8a9b0c1d';
        $this->assertSame('product', BuilderDocumentSchema::contextOf('product_layout'));
        $this->assertSame('product', BuilderDocumentSchema::contextOf("product_layout@category:{$uuid}"));
        $this->assertSame('page', BuilderDocumentSchema::contextOf('product_layouts'));
        $this->assertContains('product', ElementRegistry::CONTEXTS);
        $this->assertSame(['type' => 'product', 'id' => $uuid], BuilderDocument::parseTarget("product_layout@product:{$uuid}"));
        $this->assertSame(['type' => 'category', 'id' => $uuid], BuilderDocument::parseTarget("zone:product.after@category:{$uuid}"));
        $this->assertNull(BuilderDocument::parseTarget("product_layout@brand:{$uuid}"));
        $this->assertSame("product_layout@category:{$uuid}", BuilderDocument::productLayoutKey('category', strtoupper($uuid)));
    }

    public function test_product_elements_take_their_defaults_and_only_fit_the_product_layout(): void
    {
        $elements = array_map(fn (string $type) => $this->el('e_'.substr($type, 8), $type), ElementRegistry::PRODUCT);
        $document = BuilderDocumentSchema::normalize($this->doc($elements), 'product');
        $props = array_column(array_map(fn (array $e) => [$e['type'], $e['props']], $document['sections'][0]['columns'][0]['elements']), 1, 0);
        $this->assertSame(['thumbnails' => 'bottom', 'zoom' => true, 'badges' => true], $props['product_gallery']);
        $this->assertSame(['tag' => 'h1'], $props['product_title']);
        $this->assertSame(['show_count' => true], $props['product_rating']);
        $this->assertSame(['show_savings' => true], $props['product_price']);
        $this->assertSame(['show_quantity' => true, 'show_whatsapp' => true, 'full_width_button' => false], $props['product_buy']);
        $this->assertSame(['fields' => ['sku', 'category']], $props['product_meta']);
        $this->assertSame(['layout' => 'tabs', 'sections' => ['description', 'specifications', 'reviews', 'questions']], $props['product_details']);
        $this->assertSame(['title' => ''], $props['product_related']);
        $this->assertSame([], $props['product_breadcrumbs']);
        $this->assertSame($document, BuilderDocumentSchema::normalize($document, 'product'), 'Idempotent.');

        foreach (ElementRegistry::PRODUCT as $type) {
            $this->assertSame(['product'], ElementRegistry::allowedIn($type), $type);
            $this->assertSame('product', ElementRegistry::group($type));
            $this->assertNull(ElementRegistry::sectionType($type));
            $this->assertFalse(ElementRegistry::hasData($type));
            foreach (['page', 'cms', 'zone', 'header', 'footer', 'template:shop'] as $context) {
                $this->assertSame('ELEMENT_NOT_ALLOWED', $this->errors($this->doc([$this->el('e_x', $type)]), $context)[0]['code'] ?? null, "{$type} in {$context}");
            }
        }
        // Whatever a shop area takes, the product page layout takes too.
        foreach (ElementRegistry::types() as $type) {
            if (in_array('zone', ElementRegistry::allowedIn($type), true)) {
                $this->assertContains('product', ElementRegistry::allowedIn($type), $type);
            }
        }
        $this->assertSame([], array_values(array_filter(ElementRegistry::types(), fn (string $t) => ! in_array($t, ElementRegistry::PRODUCT, true)
            && in_array('product', ElementRegistry::allowedIn($t), true) && ! in_array('zone', ElementRegistry::allowedIn($t), true))));
        $this->assertSame([], $this->errorsOrNone($this->doc([$this->el('e_h', 'heading', ['text' => 'Hi', 'level' => 2]), $this->el('e_t', 'trust_badges')])));
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function errorsOrNone(array $document): array
    {
        try {
            BuilderDocumentSchema::normalize($document, 'product');
        } catch (InvalidBuilderDocument $e) {
            return $e->errors;
        }

        return [];
    }

    public function test_product_element_props_are_checked(): void
    {
        $set = [
            $this->el('e_gallery', 'product_gallery', ['thumbnails' => 'left', 'zoom' => false, 'badges' => false, 'junk' => 1]),
            $this->el('e_title', 'product_title', ['tag' => 'h2']),
            $this->el('e_meta', 'product_meta', ['fields' => ['stock', 'brand', 'sku']]),
            $this->el('e_details', 'product_details', ['layout' => 'accordion', 'sections' => ['reviews', 'description']]),
            $this->el('e_related', 'product_related', ['title' => 'You may also like']),
        ];
        $set[4]['translations'] = ['bn' => ['title' => 'আরও দেখুন']];
        $elements = BuilderDocumentSchema::normalize($this->doc($set), 'product')['sections'][0]['columns'][0]['elements'];
        $this->assertSame(['thumbnails' => 'left', 'zoom' => false, 'badges' => false], $elements[0]['props']);
        $this->assertSame(['tag' => 'h2'], $elements[1]['props']);
        $this->assertSame(['fields' => ['stock', 'brand', 'sku']], $elements[2]['props']);
        $this->assertSame(['layout' => 'accordion', 'sections' => ['reviews', 'description']], $elements[3]['props']);
        $this->assertSame(['title' => 'You may also like'], $elements[4]['props']);
        $this->assertSame(['bn' => ['title' => 'আরও দেখুন']], $elements[4]['translations']);

        $errors = $this->errors($this->doc([
            $this->el('e_gallery', 'product_gallery', ['thumbnails' => 'right', 'zoom' => 'yes']),
            $this->el('e_title', 'product_title', ['tag' => 'h3']),
            $this->el('e_rating', 'product_rating', ['show_count' => 1]),
            $this->el('e_meta', 'product_meta', ['fields' => ['sku', 'sku']]),
            $this->el('e_meta2', 'product_meta', ['fields' => []]),
            $this->el('e_details', 'product_details', ['layout' => 'grid', 'sections' => ['faq']]),
            $this->el('e_recent', 'product_recently_viewed', ['title' => str_repeat('x', 121)]),
        ]));
        $paths = array_column($errors, 'path');
        foreach (['0.props.thumbnails', '0.props.zoom', '1.props.tag', '2.props.show_count', '3.props.fields', '4.props.fields', '5.props.layout', '5.props.sections', '6.props.title'] as $suffix) {
            $this->assertContains('sections.0.columns.0.elements.'.$suffix, $paths, $suffix);
        }
    }

    public function test_the_buy_block_fits_once_and_the_quick_buy_bar_is_a_document_setting(): void
    {
        $errors = $this->errors($this->doc([$this->el('e_buy', 'product_buy'), $this->el('e_buy2', 'product_buy')]));
        $this->assertSame([['sections.0.columns.0.elements.1', 'e_buy2', BuilderDocumentSchema::PRODUCT_BUY_DUPLICATE]], array_map(fn (array $e) => [$e['path'], $e['node_id'], $e['code'] ?? null], $errors));
        // One buy block, also inside an inner row.
        $this->assertNotSame([], $this->errors($this->doc([$this->el('e_buy', 'product_buy'), [
            'id' => 'e_row', 'type' => 'inner_row', 'props' => [],
            'columns' => [['id' => 'c_in', 'width' => ['base' => 100], 'elements' => [$this->el('e_buy2', 'product_buy')]]],
        ]])));

        // Absent: on (not stored); set: kept.
        $this->assertArrayNotHasKey('quick_buy_bar', BuilderDocumentSchema::normalize($this->doc([]), 'product'));
        $this->assertFalse(BuilderDocumentSchema::normalize($this->doc([], ['quick_buy_bar' => false]), 'product')['quick_buy_bar']);
        $this->assertTrue(BuilderDocumentSchema::normalize($this->doc([], ['quick_buy_bar' => true]), 'product')['quick_buy_bar']);
        $this->assertSame('quick_buy_bar', $this->errors($this->doc([], ['quick_buy_bar' => 'off']))[0]['path']);
        $this->assertSame('quick_buy_bar', $this->errors($this->doc([], ['quick_buy_bar' => false]), 'page')[0]['path']);
        $this->assertSame('quick_buy_bar', $this->errors($this->doc([], ['quick_buy_bar' => false]), 'zone')[0]['path']);
    }

    public function test_the_registry_describes_the_product_elements(): void
    {
        $meta = ElementRegistry::metadata();
        $byType = array_column($meta['types'], null, 'type');
        $this->assertContains('product', $meta['enums']['contexts']);
        $this->assertSame('product', $meta['enums']['groups'][6]);
        $this->assertSame(['product'], $byType['product_buy']['allowed_in']);
        $this->assertSame('Buy', $byType['product_buy']['label']);
        $this->assertSame(['title'], $byType['product_related']['translatable']);
        $this->assertSame(['bottom', 'left', 'none'], $meta['enums']['product_gallery_thumbnails']);
        $this->assertSame(['h1', 'h2'], $meta['enums']['product_title_tags']);
        $this->assertSame(['sku', 'category', 'brand', 'stock'], $meta['enums']['product_meta_fields']);
        $this->assertSame(['tabs', 'accordion', 'stacked'], $meta['enums']['product_details_layouts']);
        $this->assertSame(['description', 'specifications', 'reviews', 'questions'], $meta['enums']['product_details_sections']);
        // Sticky sections, global sections and A/B tests work as in shop areas.
        $this->assertContains('product', BuilderDocumentSchema::STICKY_CONTEXTS);
        $this->assertContains('product', BuilderDocumentSchema::GLOBAL_SECTION_CONTEXTS);
    }
}
