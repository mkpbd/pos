<?php

namespace App\Modules\Storefront\Tests\Unit;

use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * OP1: the order page's own parts — where they may stand, how often, and their props with the list
 * of what a part shows always whole.
 */
class BuilderOrderPartsSchemaTest extends TestCase
{
    /**
     * @param  list<array<string, mixed>>  $elements
     * @return array<string, mixed>
     */
    private static function document(array $elements): array
    {
        return ['schema_version' => 1, 'sections' => [['id' => 's_a', 'type' => 'section', 'columns' => [['id' => 'c_a', 'width' => ['base' => 100], 'elements' => $elements]]]]];
    }

    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    private static function element(string $type, array $props = [], ?string $id = null): array
    {
        return ['id' => $id ?? 'e_'.$type, 'type' => $type, 'props' => $props];
    }

    /**
     * @param  list<array<string, mixed>>  $elements
     * @return array<string, ?string> error code by path
     */
    private static function errors(array $elements, string $context = 'template:order'): array
    {
        try {
            BuilderDocumentSchema::normalize(self::document($elements), $context);
        } catch (InvalidBuilderDocument $e) {
            return array_combine(array_column($e->errors, 'path'), array_map(fn (array $error) => $error['code'] ?? null, $e->errors));
        }

        return [];
    }

    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    private static function props(string $type, array $props = []): array
    {
        return BuilderDocumentSchema::normalize(self::document([self::element($type, $props)]), 'template:order')['sections'][0]['columns'][0]['elements'][0]['props'];
    }

    public function test_every_part_has_whole_defaults_and_normalizing_is_idempotent(): void
    {
        foreach (ElementRegistry::ORDER as $type) {
            $props = self::props($type);
            $this->assertEquals(ElementRegistry::defaults($type), $props, $type);
            $this->assertSame($props, self::props($type, $props), $type);
            $this->assertSame(ElementRegistry::ORDER_PART_FIELDS[$type], array_column($props['fields'], 'id'), $type);
            $this->assertSame('order', ElementRegistry::group($type));
            $this->assertSame(count(ElementRegistry::ORDER_PART_FIELDS[$type]) + ElementRegistry::ORDER_LINES_MAX, ElementRegistry::LIST_LIMITS["{$type}.fields"][1], $type);
        }
    }

    public function test_the_parts_only_stand_on_the_order_page_once_each_and_never_beside_the_whole_summary(): void
    {
        $part = self::element('order_items');
        foreach (['page', 'template:checkout', 'template:shop', 'header'] as $context) {
            $this->assertSame('ELEMENT_NOT_ALLOWED', self::errors([$part], $context)['sections.0.columns.0.elements.0.type'] ?? null, $context);
        }
        $this->assertSame('ELEMENT_NOT_ALLOWED', self::errors([self::element('checkout_contact')])['sections.0.columns.0.elements.0.type'] ?? null);

        $this->assertSame(['sections.0.columns.0.elements.1' => 'TEMPLATE_CORE_DUPLICATE'], self::errors([$part, self::element('order_items', [], 'e_two')]));
        $this->assertSame(['sections.0.columns.0.elements.0' => 'ORDER_PARTS_MIXED'], self::errors([self::element('order_summary'), $part]));
        $this->assertSame([], self::errors(array_map(fn (string $type) => self::element($type), ElementRegistry::ORDER)));
    }

    public function test_an_order_page_made_of_parts_needs_only_how_to_pay(): void
    {
        $this->assertSame(['order_summary'], BuilderDocumentSchema::mainParts(self::document([]), 'order'));
        $this->assertSame(['order_summary'], BuilderDocumentSchema::mainParts(self::document([self::element('order_summary')]), 'order'));
        $this->assertSame(['order_payment'], BuilderDocumentSchema::mainParts(self::document([self::element('order_heading')]), 'order'));
    }

    public function test_the_list_of_a_part_keeps_its_order_words_and_own_lines_and_is_always_whole(): void
    {
        $fields = self::props('order_delivery', ['fields' => [
            ['id' => 'payment', 'label' => 'How you pay'],
            ['id' => 'f_line1', 'label' => 'We call before we come.', 'hidden' => true],
            ['id' => 'contact', 'label' => '', 'hidden' => true],
        ]])['fields'];
        $this->assertSame([
            ['id' => 'payment', 'label' => 'How you pay', 'hidden' => false],
            // An own line is taken out, never hidden.
            ['id' => 'f_line1', 'label' => 'We call before we come.', 'hidden' => false],
            ['id' => 'contact', 'label' => '', 'hidden' => true],
            // Left out of the list: added at its end.
            ['id' => 'method', 'label' => '', 'hidden' => false],
            ['id' => 'courier', 'label' => '', 'hidden' => false],
        ], $fields);
    }

    /**
     * @param  array<string, mixed>  $props
     */
    #[DataProvider('wrongProps')]
    public function test_wrong_props_are_refused(string $type, array $props, string $path): void
    {
        $this->assertArrayHasKey("sections.0.columns.0.elements.0.props.{$path}", self::errors([self::element($type, $props)]));
    }

    /**
     * @return array<string, array{string, array<string, mixed>, string}>
     */
    public static function wrongProps(): array
    {
        $lines = array_map(fn (int $i) => ['id' => "f_{$i}a", 'label' => 'Line'], range(1, 11));

        return [
            'an own line without words' => ['order_items', ['fields' => [['id' => 'f_line1', 'label' => ' ']]], 'fields.0.label'],
            'too long a line' => ['order_items', ['fields' => [['id' => 'f_line1', 'label' => str_repeat('a', 301)]]], 'fields.0.label'],
            'the products left out' => ['order_items', ['fields' => [['id' => 'items', 'hidden' => true]]], 'fields.0.hidden'],
            'how to pay left out' => ['order_payment', ['fields' => [['id' => 'pay', 'hidden' => true]]], 'fields.0.hidden'],
            'an entry twice' => ['order_address', ['fields' => [['id' => 'phone'], ['id' => 'phone']]], 'fields.1.id'],
            // The list still has room for the entries left out of it: counted as lines all the same.
            'too many own lines' => ['order_heading', ['fields' => $lines], 'fields'],
            'an unknown box' => ['order_totals', ['box' => 'glass'], 'box'],
            'an unknown alignment' => ['order_heading', ['align' => 'right'], 'align'],
            'a wrong colour' => ['order_timeline', ['accent_color' => 'red'], 'accent_color'],
            'too long a heading' => ['order_payment', ['title' => str_repeat('a', 81)], 'title'],
        ];
    }

    public function test_bangla_words_of_lines_and_headings_are_kept(): void
    {
        $element = self::element('order_heading', ['fields' => [['id' => 'title', 'label' => 'Thanks {name}'], ['id' => 'f_line1', 'label' => 'See you soon']]]);
        $element['translations'] = ['bn' => ['later_title' => 'আপনার অর্ডার', 'fields.title.label' => 'ধন্যবাদ {name}', 'fields.f_line1.label' => 'আবার দেখা হবে']];
        $saved = BuilderDocumentSchema::normalize(self::document([$element]), 'template:order')['sections'][0]['columns'][0]['elements'][0];
        $this->assertEquals($element['translations'], $saved['translations']);
    }
}
