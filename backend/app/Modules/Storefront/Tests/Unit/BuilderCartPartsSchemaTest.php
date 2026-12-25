<?php

namespace App\Modules\Storefront\Tests\Unit;

use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * CP1: the cart page's own parts — where they may stand, how often, which a cart can't do without,
 * and their props.
 */
class BuilderCartPartsSchemaTest extends TestCase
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
    private static function errors(array $elements, string $context = 'template:cart'): array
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
        return BuilderDocumentSchema::normalize(self::document([self::element($type, $props)]), 'template:cart')['sections'][0]['columns'][0]['elements'][0]['props'];
    }

    public function test_every_part_has_whole_defaults_and_normalizing_is_idempotent(): void
    {
        foreach (ElementRegistry::CART as $type) {
            $props = self::props($type);
            $this->assertEquals(ElementRegistry::defaults($type), $props, $type);
            $this->assertSame($props, self::props($type, [...$props, 'extra' => 1]), $type);
            $this->assertSame('cart', ElementRegistry::group($type));
            $this->assertSame(['template'], ElementRegistry::allowedIn($type), $type);
            $this->assertNull(ElementRegistry::sectionType($type), $type);
        }
    }

    public function test_the_parts_only_stand_on_the_cart_page_once_each_and_never_beside_the_whole_cart(): void
    {
        $part = self::element('cart_totals');
        foreach (['page', 'template:checkout', 'template:order', 'template:shop', 'header'] as $context) {
            $this->assertSame('ELEMENT_NOT_ALLOWED', self::errors([$part], $context)['sections.0.columns.0.elements.0.type'] ?? null, $context);
        }
        $this->assertSame('ELEMENT_NOT_ALLOWED', self::errors([self::element('order_items')])['sections.0.columns.0.elements.0.type'] ?? null);

        $this->assertSame(['sections.0.columns.0.elements.1' => 'TEMPLATE_CORE_DUPLICATE'], self::errors([$part, self::element('cart_totals', [], 'e_two')]));
        $this->assertSame(['sections.0.columns.0.elements.0' => 'CART_PARTS_MIXED'], self::errors([self::element('cart_body'), $part]));
        $this->assertSame([], self::errors(array_map(fn (string $type) => self::element($type), ElementRegistry::CART)));
    }

    public function test_a_cart_made_of_parts_needs_its_products_and_the_checkout_button(): void
    {
        $this->assertSame(['cart_body'], BuilderDocumentSchema::mainParts(self::document([]), 'cart'));
        $this->assertSame(['cart_body'], BuilderDocumentSchema::mainParts(self::document([self::element('cart_body')]), 'cart'));
        $this->assertSame(['cart_items', 'cart_checkout'], BuilderDocumentSchema::mainParts(self::document([self::element('cart_coupon')]), 'cart'));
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
        return [
            'an unknown box' => ['cart_totals', ['box' => 'glass'], 'box'],
            'too long a heading' => ['cart_totals', ['title' => str_repeat('a', 81)], 'title'],
            'too long a button' => ['cart_checkout', ['label' => str_repeat('a', 61)], 'label'],
            'too long words for the empty cart' => ['cart_items', ['empty_text' => str_repeat('a', 121)], 'empty_text'],
            'a switch that is no switch' => ['cart_items', ['show_count' => 'yes'], 'show_count'],
        ];
    }

    public function test_bangla_words_are_kept(): void
    {
        $element = self::element('cart_checkout', ['label' => 'Order now', 'continue_label' => 'Keep looking']);
        $element['translations'] = ['bn' => ['label' => 'এখনই অর্ডার করুন', 'continue_label' => 'আরও দেখুন']];
        $saved = BuilderDocumentSchema::normalize(self::document([$element]), 'template:cart')['sections'][0]['columns'][0]['elements'][0];
        $this->assertEquals($element['translations'], $saved['translations']);
    }
}
