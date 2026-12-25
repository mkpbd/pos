<?php

namespace App\Modules\Storefront\Tests\Unit;

use App\Modules\Storefront\Domain\Builder\BuilderDiff;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use App\Modules\Storefront\Domain\Builder\StyleSchema;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * U3 (editor items): the name and the lock of an item, the optional laptop width of styles and
 * columns, and the pressed and disabled looks — all kept only when set.
 */
class BuilderU3SchemaTest extends TestCase
{
    /**
     * @param  array<string, mixed>  $element
     * @param  array<string, mixed>  $column
     * @param  array<string, mixed>  $section
     * @return array<string, mixed>
     */
    private function doc(array $element = [], array $column = [], array $section = []): array
    {
        return ['schema_version' => 1, 'sections' => [$section + [
            'id' => 's_one', 'type' => 'section',
            'columns' => [$column + [
                'id' => 'c_one', 'width' => ['base' => 100],
                'elements' => [$element + ['id' => 'e_one', 'type' => 'heading', 'props' => ['text' => 'Hello', 'level' => 2]]],
            ]],
        ]]];
    }

    /**
     * @return array<string, mixed>
     */
    private function section(array $document): array
    {
        return BuilderDocumentSchema::normalize($document, 'page')['sections'][0];
    }

    public function test_documents_without_u3_values_have_none(): void
    {
        $section = $this->section($this->doc(['style' => ['base' => ['color' => '#111111'], 'tablet' => ['color' => '#222222']]], ['width' => ['base' => 50, 'tablet' => 100]]));

        foreach ([$section, $section['columns'][0], $section['columns'][0]['elements'][0]] as $node) {
            $this->assertArrayNotHasKey('name', $node);
            $this->assertArrayNotHasKey('locked', $node);
        }
        $this->assertSame(['base' => 50, 'tablet' => 100], $section['columns'][0]['width']);
        $this->assertSame(['base' => ['color' => '#111111'], 'tablet' => ['color' => '#222222']], $section['columns'][0]['elements'][0]['style']);
    }

    public function test_names_and_locks_are_kept_on_sections_columns_and_elements(): void
    {
        $document = $this->doc(['name' => '  Main title ', 'locked' => true], ['name' => 'বাম পাশ', 'locked' => false], ['name' => '', 'locked' => true]);
        $section = $this->section($document);

        $this->assertArrayNotHasKey('name', $section);
        $this->assertTrue($section['locked']);
        $this->assertSame('বাম পাশ', $section['columns'][0]['name']);
        $this->assertArrayNotHasKey('locked', $section['columns'][0]);
        $this->assertSame('Main title', $section['columns'][0]['elements'][0]['name']);
        $this->assertTrue($section['columns'][0]['elements'][0]['locked']);

        $once = BuilderDocumentSchema::normalize($document, 'page');
        $this->assertSame($once, BuilderDocumentSchema::normalize($once, 'page'));
    }

    /**
     * @return array<string, array{array<string, mixed>, string}>
     */
    public static function badMarks(): array
    {
        return [
            'long name' => [['name' => str_repeat('ক', 61)], 'sections.0.columns.0.elements.0.name'],
            'name not a text' => [['name' => ['a']], 'sections.0.columns.0.elements.0.name'],
            'lock not a yes or no' => [['locked' => 'yes'], 'sections.0.columns.0.elements.0.locked'],
        ];
    }

    #[DataProvider('badMarks')]
    public function test_wrong_names_and_locks_are_refused_with_their_place(array $element, string $path): void
    {
        try {
            BuilderDocumentSchema::normalize($this->doc($element), 'page');
        } catch (InvalidBuilderDocument $e) {
            $this->assertSame([$path], array_column($e->errors, 'path'));
            $this->assertSame('e_one', $e->errors[0]['node_id']);

            return;
        }
        $this->fail('The document was accepted.');
    }

    public function test_a_name_of_sixty_characters_is_allowed(): void
    {
        $name = str_repeat('ক', 60);
        $this->assertSame($name, $this->section($this->doc(['name' => $name]))['columns'][0]['elements'][0]['name']);
    }

    public function test_the_laptop_width_is_kept_between_the_computer_and_the_tablet(): void
    {
        $section = $this->section($this->doc(
            ['style' => ['mobile' => ['color' => '#444444'], 'laptop' => ['color' => '#222222', 'motion' => ['entrance' => 'fade']], 'base' => ['color' => '#111111']]],
            ['width' => ['base' => 25, 'laptop' => 50]],
        ));

        $this->assertSame(['base', 'laptop', 'mobile'], array_keys($section['columns'][0]['elements'][0]['style']));
        // Motion is set once, for every screen.
        $this->assertSame(['color' => '#222222'], $section['columns'][0]['elements'][0]['style']['laptop']);
        $this->assertSame(['base' => 25, 'laptop' => 50], $section['columns'][0]['width']);
    }

    public function test_pressed_and_disabled_looks_are_bounded(): void
    {
        $style = StyleSchema::normalize(['base' => ['effects' => [
            'pressed' => ['color' => '#ffffff', 'background_color' => 'red;}', 'transform' => 'shrink', 'width' => '10px'],
            'disabled' => ['background_color' => '#eeeeee', 'opacity' => 0.5],
        ]]]);
        $this->assertSame(['color' => '#ffffff', 'transform' => 'shrink'], $style['base']['effects']['pressed']);
        $this->assertSame(['background_color' => '#eeeeee', 'opacity' => 0.5], $style['base']['effects']['disabled']);

        $this->assertSame([], StyleSchema::normalize(['base' => ['effects' => ['pressed' => ['transform' => 'spin'], 'disabled' => ['opacity' => 4]]]]));
        $this->assertSame(StyleSchema::PRESSED_TRANSFORMS, ElementRegistry::metadata()['enums']['pressed_transforms']);
    }

    public function test_changes_are_listed_by_the_name_people_gave(): void
    {
        $from = BuilderDocumentSchema::normalize($this->doc(['name' => 'Main title']), 'page');
        $diff = BuilderDiff::compare($from, ['schema_version' => 1, 'sections' => []]);

        $this->assertContains('Main title', array_column($diff['removed'], 'label'));
    }
}
