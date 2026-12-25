<?php

namespace App\Modules\Storefront\Tests\Unit;

use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * PP1: the blog post page's and the "page not found" page's own parts — where they may stand, how
 * often, which a page can't do without, and their props.
 */
class BuilderPagePartsSchemaTest extends TestCase
{
    private const PAGES = ['blog_post' => ['post', ElementRegistry::POST, 'blog_post_body', 'POST_PARTS_MIXED'], 'not_found' => ['not_found', ElementRegistry::NOT_FOUND, 'not_found_message', 'NOT_FOUND_PARTS_MIXED']];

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
    private static function errors(array $elements, string $context): array
    {
        try {
            BuilderDocumentSchema::normalize(self::document($elements), $context);
        } catch (InvalidBuilderDocument $e) {
            return array_combine(array_column($e->errors, 'path'), array_map(fn (array $error) => $error['code'] ?? null, $e->errors));
        }

        return [];
    }

    private static function templateOf(string $type): string
    {
        return in_array($type, ElementRegistry::POST, true) ? 'template:blog_post' : 'template:not_found';
    }

    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    private static function props(string $type, array $props = []): array
    {
        return BuilderDocumentSchema::normalize(self::document([self::element($type, $props)]), self::templateOf($type))['sections'][0]['columns'][0]['elements'][0]['props'];
    }

    public function test_every_part_has_whole_defaults_and_normalizing_is_idempotent(): void
    {
        foreach (self::PAGES as [$group, $types]) {
            foreach ($types as $type) {
                $props = self::props($type);
                $this->assertEquals(ElementRegistry::defaults($type), $props, $type);
                $this->assertSame($props, self::props($type, [...$props, 'extra' => 1]), $type);
                $this->assertSame($group, ElementRegistry::group($type), $type);
                $this->assertSame(['template'], ElementRegistry::allowedIn($type), $type);
                $this->assertNull(ElementRegistry::sectionType($type), $type);
                $this->assertNotSame($type, ElementRegistry::label($type), $type);
            }
        }
    }

    public function test_the_parts_only_stand_on_their_own_page_once_each_and_never_beside_the_whole(): void
    {
        foreach (self::PAGES as $template => [, $types, $whole, $mixed]) {
            $own = "template:{$template}";
            $part = self::element($types[0]);
            foreach (['page', 'template:cart', 'template:shop', $template === 'blog_post' ? 'template:not_found' : 'template:blog_post', 'header'] as $context) {
                $this->assertSame('ELEMENT_NOT_ALLOWED', self::errors([$part], $context)['sections.0.columns.0.elements.0.type'] ?? null, "{$types[0]} in {$context}");
            }
            $this->assertSame('ELEMENT_NOT_ALLOWED', self::errors([self::element('cart_totals')], $own)['sections.0.columns.0.elements.0.type'] ?? null);
            $this->assertSame(['sections.0.columns.0.elements.1' => 'TEMPLATE_CORE_DUPLICATE'], self::errors([$part, self::element($types[0], [], 'e_two')], $own));
            $this->assertSame(['sections.0.columns.0.elements.0' => $mixed], self::errors([self::element($whole), $part], $own));
            $this->assertSame([], self::errors(array_map(fn (string $type) => self::element($type), $types), $own));
        }
    }

    public function test_a_page_made_of_parts_needs_its_main_one(): void
    {
        $this->assertSame(['blog_post_body'], BuilderDocumentSchema::mainParts(self::document([]), 'blog_post'));
        $this->assertSame(['blog_post_body'], BuilderDocumentSchema::mainParts(self::document([self::element('blog_post_body')]), 'blog_post'));
        $this->assertSame(['post_content'], BuilderDocumentSchema::mainParts(self::document([self::element('post_header')]), 'blog_post'));
        $this->assertSame(['not_found_message'], BuilderDocumentSchema::mainParts(self::document([]), 'not_found'));
        $this->assertSame(['not_found_text'], BuilderDocumentSchema::mainParts(self::document([self::element('not_found_search')]), 'not_found'));
    }

    /**
     * @param  array<string, mixed>  $props
     */
    #[DataProvider('wrongProps')]
    public function test_wrong_props_are_refused(string $type, array $props, string $path): void
    {
        $this->assertArrayHasKey("sections.0.columns.0.elements.0.props.{$path}", self::errors([self::element($type, $props)], self::templateOf($type)));
    }

    /**
     * @return array<string, array{string, array<string, mixed>, string}>
     */
    public static function wrongProps(): array
    {
        return [
            'a switch that is no switch' => ['post_header', ['show_title' => 'yes'], 'show_title'],
            'another one' => ['post_navigation', ['show_adjacent' => 1], 'show_adjacent'],
            'too long a heading for the related posts' => ['post_related', ['title' => str_repeat('a', 81)], 'title'],
            'too long a heading' => ['not_found_text', ['heading' => str_repeat('a', 121)], 'heading'],
            'too long a message' => ['not_found_text', ['text' => str_repeat('a', 401)], 'text'],
            'too long a button' => ['not_found_links', ['home_label' => str_repeat('a', 41)], 'home_label'],
        ];
    }

    public function test_bangla_words_are_kept(): void
    {
        $element = self::element('not_found_text', ['heading' => 'Nothing here', 'text' => 'Try the search.']);
        $element['translations'] = ['bn' => ['heading' => 'এখানে কিছু নেই', 'text' => 'সার্চ করে দেখুন।']];
        $saved = BuilderDocumentSchema::normalize(self::document([$element]), 'template:not_found')['sections'][0]['columns'][0]['elements'][0];
        $this->assertEquals($element['translations'], $saved['translations']);
    }
}
