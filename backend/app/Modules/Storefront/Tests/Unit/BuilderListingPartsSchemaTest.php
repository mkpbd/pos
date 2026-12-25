<?php

namespace App\Modules\Storefront\Tests\Unit;

use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * LP1: a listing page's own parts — where they may stand (the shop, category, brand and search
 * pages), how often, which a listing can't do without, and their props.
 */
class BuilderListingPartsSchemaTest extends TestCase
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
    private static function errors(array $elements, string $context = 'template:category'): array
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
        return BuilderDocumentSchema::normalize(self::document([self::element($type, $props)]), 'template:category')['sections'][0]['columns'][0]['elements'][0]['props'];
    }

    public function test_every_part_has_whole_defaults_and_normalizing_is_idempotent(): void
    {
        foreach (ElementRegistry::LISTING as $type) {
            $props = self::props($type);
            $this->assertEquals(ElementRegistry::defaults($type), $props, $type);
            $this->assertSame($props, self::props($type, [...$props, 'extra' => 1]), $type);
            $this->assertSame('listing', ElementRegistry::group($type));
            $this->assertSame(['template'], ElementRegistry::allowedIn($type), $type);
            $this->assertNull(ElementRegistry::sectionType($type), $type);
        }
    }

    public function test_the_parts_stand_on_every_listing_page_and_nowhere_else(): void
    {
        $all = array_map(fn (string $type) => self::element($type), ElementRegistry::LISTING);
        foreach (ElementRegistry::LISTING_TEMPLATES as $template) {
            $this->assertSame([], self::errors($all, 'template:'.$template), $template);
            $this->assertSame(ElementRegistry::LISTING, ElementRegistry::TEMPLATE_PARTS[$template], $template);
        }
        $part = self::element('listing_toolbar');
        foreach (['page', 'template:cart', 'template:checkout', 'template:order', 'template:blog_post', 'template:not_found', 'header'] as $context) {
            $this->assertSame('ELEMENT_NOT_ALLOWED', self::errors([$part], $context)['sections.0.columns.0.elements.0.type'] ?? null, $context);
        }
        // The other pages' parts stay off the listing pages, as before.
        foreach (['cart_totals', 'order_items', 'checkout_payment'] as $other) {
            $this->assertSame('ELEMENT_NOT_ALLOWED', self::errors([self::element($other)], 'template:shop')['sections.0.columns.0.elements.0.type'] ?? null, $other);
        }
    }

    public function test_each_part_fits_once_and_never_beside_the_whole_listing(): void
    {
        $part = self::element('listing_filters');
        $this->assertSame(['sections.0.columns.0.elements.1' => 'TEMPLATE_CORE_DUPLICATE'], self::errors([$part, self::element('listing_filters', [], 'e_two')]));
        $whole = self::element('product_listing', ['scope' => 'current']);
        foreach (ElementRegistry::LISTING_TEMPLATES as $template) {
            $this->assertSame(['sections.0.columns.0.elements.0' => 'LISTING_PARTS_MIXED'], self::errors([$whole, $part], 'template:'.$template), $template);
        }
    }

    public function test_a_listing_made_of_parts_needs_its_products(): void
    {
        foreach (ElementRegistry::LISTING_TEMPLATES as $template) {
            $this->assertSame(['product_listing'], BuilderDocumentSchema::mainParts(self::document([]), $template), $template);
            $this->assertSame(['product_listing'], BuilderDocumentSchema::mainParts(self::document([self::element('product_listing')]), $template), $template);
            $this->assertSame(['listing_products'], BuilderDocumentSchema::mainParts(self::document([self::element('listing_header')]), $template), $template);
        }
    }

    public function test_the_products_part_takes_the_card_hover_of_the_whole_listing(): void
    {
        $element = self::element('listing_products', ['card_hover' => 'second_image']);
        $saved = BuilderDocumentSchema::normalize(self::document([$element]), 'template:shop')['sections'][0]['columns'][0]['elements'][0];
        $this->assertSame('second_image', $saved['props']['card_hover']);
    }

    public function test_a_filter_group_left_out_is_on(): void
    {
        $props = self::props('listing_filters', ['filters' => ['price' => false]]);
        $this->assertFalse($props['filters']['price']);
        $this->assertSame(ElementRegistry::LISTING_FILTERS, array_keys($props['filters']));
        $this->assertSame([true], array_values(array_unique(array_slice(array_values($props['filters']), 1))));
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
            'an unknown box' => ['listing_toolbar', ['box' => 'glass'], 'box'],
            'an unknown place for the filters' => ['listing_filters', ['layout' => 'floating'], 'layout'],
            'filters that are no list of switches' => ['listing_filters', ['filters' => 'all'], 'filters'],
            'a filter switch that is no switch' => ['listing_filters', ['filters' => ['price' => 'yes']], 'filters.price'],
            'a page size the store does not offer' => ['listing_products', ['per_page' => 25], 'per_page'],
            'too many products in a row' => ['listing_products', ['columns' => ['desktop' => 9]], 'columns.desktop'],
            'an unknown order' => ['listing_products', ['sort_default' => 'random'], 'sort_default'],
            'an unknown way to page' => ['listing_products', ['pagination' => 'endless'], 'pagination'],
            'an unknown description' => ['listing_header', ['description' => 'tiny'], 'description'],
            'a switch that is no switch' => ['listing_header', ['show_banner' => 'yes'], 'show_banner'],
        ];
    }
}
