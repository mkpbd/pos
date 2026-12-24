<?php

namespace App\Modules\Storefront\Tests\Unit;

use App\Modules\Storefront\Application\Queries\CheckoutDesignFields;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * CB1–CB3: the checkout's own parts — where they may stand, how often, their props with the
 * standard fields' list always whole, and the store's own inputs.
 */
class BuilderCheckoutPartsSchemaTest extends TestCase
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
    private static function errors(array $elements, string $context = 'template:checkout'): array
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
        return BuilderDocumentSchema::normalize(self::document([self::element($type, $props)]), 'template:checkout')['sections'][0]['columns'][0]['elements'][0]['props'];
    }

    public function test_every_part_has_whole_defaults_and_normalizing_is_idempotent(): void
    {
        foreach (ElementRegistry::CHECKOUT as $type) {
            $props = self::props($type);
            $this->assertEqualsCanonicalizing(array_keys(ElementRegistry::defaults($type)), array_keys($props), $type);
            $this->assertEquals(ElementRegistry::defaults($type), $props, $type);
            $this->assertSame($props, self::props($type, $props), $type);
            $this->assertSame('checkout', ElementRegistry::group($type));
        }
    }

    public function test_parts_stand_only_on_the_checkout(): void
    {
        foreach (['page', 'cms', 'template:cart', 'template:shop', 'product', 'zone', 'popup'] as $context) {
            $errors = self::errors([self::element('checkout_contact')], $context);
            $this->assertSame('ELEMENT_NOT_ALLOWED', $errors['sections.0.columns.0.elements.0.type'] ?? null, $context);
        }
        $this->assertSame([], self::errors([self::element('checkout_contact')]));
    }

    public function test_each_part_once_and_never_beside_the_whole_form(): void
    {
        $this->assertSame(['sections.0.columns.0.elements.1' => 'TEMPLATE_CORE_DUPLICATE'], self::errors([
            self::element('checkout_payment'), self::element('checkout_payment', [], 'e_again'),
        ]));
        $this->assertSame(['sections.0.columns.0.elements.0' => 'CHECKOUT_PARTS_MIXED'], self::errors([
            self::element('checkout_body'), self::element('checkout_field'),
        ]));
        $inputs = array_map(fn (int $i) => self::element('checkout_field', [], 'e_q'.$i), range(1, ElementRegistry::CHECKOUT_FIELDS_MAX));
        $this->assertSame([], self::errors($inputs));
        $this->assertCount(1, self::errors([...$inputs, self::element('checkout_field', [], 'e_more')]));
    }

    public function test_main_parts_are_the_whole_form_or_each_required_part(): void
    {
        $this->assertSame(['checkout_body'], BuilderDocumentSchema::mainParts(self::document([]), 'checkout'));
        $this->assertSame(['checkout_body'], BuilderDocumentSchema::mainParts(self::document([self::element('checkout_body')]), 'checkout'));
        $this->assertSame(ElementRegistry::CHECKOUT_REQUIRED, BuilderDocumentSchema::mainParts(self::document([self::element('checkout_notes')]), 'checkout'));
        $this->assertSame(['cart_body'], BuilderDocumentSchema::mainParts(self::document([]), 'cart'));
    }

    public function test_the_standard_fields_keep_their_order_and_none_gets_lost(): void
    {
        $fields = self::props('checkout_address', ['fields' => [
            ['id' => 'address_line', 'label' => 'House and road', 'width' => 'two_thirds', 'phone_width' => 'half'],
            ['id' => 'postcode', 'hidden' => true],
        ]])['fields'];
        $this->assertSame(['address_line', 'postcode', 'division', 'district', 'area'], array_column($fields, 'id'));
        $this->assertSame(['id' => 'address_line', 'width' => 'two_thirds', 'phone_width' => 'half', 'label' => 'House and road', 'placeholder' => '', 'help' => '', 'hidden' => false], $fields[0]);
        $this->assertSame(['half', true], [$fields[1]['width'], $fields[1]['hidden']]);

        // A field the order needs cannot be left out; one the checkout does not have is refused.
        $path = 'sections.0.columns.0.elements.0.props.fields.0.';
        $this->assertSame([$path.'hidden'], array_keys(self::errors([self::element('checkout_address', ['fields' => [['id' => 'district', 'hidden' => true]]])])));
        $this->assertSame([$path.'id'], array_keys(self::errors([self::element('checkout_contact', ['fields' => [['id' => 'password']]])])));
        $this->assertSame(['sections.0.columns.0.elements.0.props.fields.1.id'], array_keys(self::errors([self::element('checkout_contact', ['fields' => [['id' => 'phone'], ['id' => 'phone']]])])));
    }

    public function test_translations_of_parts_and_their_fields_are_kept(): void
    {
        $contact = self::element('checkout_contact');
        $contact['translations'] = ['bn' => ['title' => 'আপনার তথ্য', 'fields.phone.label' => 'মোবাইল', 'fields.phone.help' => 'এই নম্বরে কল দেব']];
        $choice = self::element('checkout_field', ['kind' => 'select', 'options' => [['id' => 'o_a', 'label' => 'A'], ['id' => 'o_b', 'label' => 'B']]]);
        $choice['translations'] = ['bn' => ['label' => 'প্রশ্ন', 'options.o_a.label' => 'ক']];
        $elements = BuilderDocumentSchema::normalize(self::document([$contact, $choice]), 'template:checkout')['sections'][0]['columns'][0]['elements'];
        $this->assertEquals($contact['translations'], $elements[0]['translations']);
        $this->assertEquals($choice['translations'], $elements[1]['translations']);
    }

    public function test_an_own_input_keeps_only_what_fits_its_kind(): void
    {
        $text = self::props('checkout_field', ['kind' => 'text', 'label' => 'Gift', 'min_length' => 3, 'max_length' => 40, 'min' => 1, 'searchable' => true, 'options' => [['id' => 'o_a', 'label' => 'A']]]);
        $this->assertSame([3, 40, null, false, []], [$text['min_length'], $text['max_length'], $text['min'], $text['searchable'], $text['options']]);

        $options = [['id' => 'o_a', 'label' => 'Morning'], ['id' => 'o_b', 'label' => 'Evening']];
        $select = self::props('checkout_field', ['kind' => 'select', 'options' => $options, 'searchable' => true, 'default_value' => 'o_b', 'read_only' => true]);
        $this->assertSame([$options, true, 'o_b', false], [$select['options'], $select['searchable'], $select['default_value'], $select['read_only']]);
        // The option it started with was removed.
        $this->assertSame('', self::props('checkout_field', ['kind' => 'select', 'options' => $options, 'default_value' => 'o_gone'])['default_value']);

        // Shoppers do not fill these in, so they are never "required".
        $hidden = self::props('checkout_field', ['kind' => 'hidden', 'label' => 'Campaign', 'default_value' => 'Eid', 'required' => true]);
        $this->assertSame(['Eid', false], [$hidden['default_value'], $hidden['required']]);
        $this->assertFalse(self::props('checkout_field', ['read_only' => true, 'default_value' => 'x', 'required' => true])['required']);
    }

    /**
     * @param  array<string, mixed>  $props
     */
    public function test_an_own_input_keeps_its_place_in_a_box_and_its_width(): void
    {
        $props = self::props('checkout_field', ['label' => 'Gift for', 'place' => 'email', 'width' => 'half', 'phone_width' => 'half']);
        $this->assertSame(['email', 'half', 'half'], [$props['place'], $props['width'], $props['phone_width']]);
        // A design made before: by itself, over the whole row.
        $props = self::props('checkout_field', ['label' => 'Gift for']);
        $this->assertSame(['', 'full', 'full'], [$props['place'], $props['width'], $props['phone_width']]);
        $this->assertSame(['sections.0.columns.0.elements.0.props.place'], array_keys(self::errors([self::element('checkout_field', ['label' => 'Gift for', 'place' => 'summary'])])));
    }

    public function test_a_label_asks_nothing(): void
    {
        $props = self::props('checkout_field', ['kind' => 'label', 'label' => 'How do we reach you?', 'help' => 'We call once.', 'required' => true]);
        $this->assertSame(['label', 'How do we reach you?', 'We call once.', false], [$props['kind'], $props['label'], $props['help'], $props['required']]);

        $content = BuilderDocumentSchema::normalize(self::document([self::element('checkout_field', ['kind' => 'label', 'label' => 'Words'], 'e_words')]), 'template:checkout');
        $this->assertSame([[], []], CheckoutDesignFields::check($content, true, ['e_words' => 'typed by hand']));
    }

    #[DataProvider('badInputs')]
    public function test_an_own_input_that_cannot_work_is_refused(array $props, string $key): void
    {
        $this->assertSame(['sections.0.columns.0.elements.0.props.'.$key], array_keys(self::errors([self::element('checkout_field', $props)])));
    }

    /**
     * @return array<string, array{0: array<string, mixed>, 1: string}>
     */
    public static function badInputs(): array
    {
        return [
            'a password' => [['kind' => 'password'], 'kind'],
            'a file' => [['kind' => 'file'], 'kind'],
            'no name' => [['label' => ' '], 'label'],
            'one choice' => [['kind' => 'radio', 'options' => [['id' => 'o_a', 'label' => 'A']]], 'options'],
            'shortest above longest' => [['min_length' => 20, 'max_length' => 10], 'min_length'],
            'a number that is none' => [['kind' => 'number', 'default_value' => 'three'], 'default_value'],
            'hidden without a value' => [['kind' => 'hidden'], 'default_value'],
            'read-only without a value' => [['read_only' => true], 'default_value'],
        ];
    }
}
