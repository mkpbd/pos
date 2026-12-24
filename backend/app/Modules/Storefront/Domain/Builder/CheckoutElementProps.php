<?php

namespace App\Modules\Storefront\Domain\Builder;

use App\Modules\Storefront\Domain\Forms\FormAnswers;

/**
 * CB1: props of the checkout's own parts (ElementRegistry::CHECKOUT) for BuilderDocumentSchema,
 * like the other normalizers: missing keys take the registry defaults, unknown keys dropped, each
 * value checked. How a part looks and what it says only — what it asks for and how the order is
 * priced, checked and placed stay the checkout's.
 *
 * CB2: `fields` of the contact and address parts — every standard field exactly once, in the
 * design's order, with its width, own name, example and help. Fields missing from the list are
 * added at its end, so a design never loses one; only an optional one can be `hidden`
 * (CHECKOUT_OPTIONAL_FIELDS; a field the store's settings require is asked for anyway).
 *
 * CB3: `checkout_field` — one input of the store's own, checked when the order is placed
 * (CheckoutDesignFields). Values that don't apply to its kind are dropped silently. CB4: `place`
 * puts it inside the box of the part before it, `width` / `phone_width` as a standard field's.
 */
final class CheckoutElementProps extends ElementProps
{
    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    public function normalize(string $type, array $props): array
    {
        $this->start($type, $props);

        return match ($type) {
            'checkout_contact', 'checkout_address' => [...$this->heading($type, true), ...$this->inputs(), 'fields' => $this->fields($type)],
            'checkout_delivery', 'checkout_payment' => [
                ...$this->heading($type, true),
                'option_style' => $this->enum('option_style', ElementRegistry::CHECKOUT_OPTION_STYLES),
                'show_icons' => $this->bool('show_icons'),
                'accent_color' => $this->nullableColor('accent_color'),
            ],
            'checkout_extra' => [...$this->heading($type, true), ...$this->inputs()],
            'checkout_notes' => [...$this->heading($type, true), ...$this->inputs(), 'open' => $this->bool('open')],
            'checkout_summary' => [
                ...$this->heading($type, false),
                'sticky' => $this->bool('sticky'),
                'phone_first' => $this->bool('phone_first'),
                'show_coupon' => $this->bool('show_coupon'),
                'show_edit_cart' => $this->bool('show_edit_cart'),
            ],
            'checkout_submit' => [
                'label' => $this->own($type, 'label'),
                'box' => $this->enum('box', ElementRegistry::CHECKOUT_PART_BOXES),
                'button_size' => $this->enum('button_size', ElementRegistry::CHECKOUT_BUTTON_SIZES),
                'button_align' => $this->enum('button_align', ElementRegistry::CHECKOUT_BUTTON_ALIGNS),
                'button_color' => $this->nullableColor('button_color'),
                'button_text_color' => $this->nullableColor('button_text_color'),
                'show_trust' => $this->bool('show_trust'),
                'trust_text' => $this->own($type, 'trust_text'),
                'mobile_bar' => $this->bool('mobile_bar'),
            ],
            'checkout_field' => $this->ownField(),
            default => [],
        };
    }

    /** A translatable text of the part ('' = the standard words). */
    private function own(string $type, string $key): string
    {
        return $this->text($this->raw($key), $key, 0, ElementRegistry::TRANSLATABLE[$type][$key]);
    }

    /**
     * @return array<string, mixed>
     */
    private function heading(string $type, bool $numbered): array
    {
        return [
            'title' => $this->own($type, 'title'),
            'show_title' => $this->bool('show_title'),
            ...($numbered ? ['show_number' => $this->bool('show_number')] : []),
            'box' => $this->enum('box', ElementRegistry::CHECKOUT_PART_BOXES),
        ];
    }

    /**
     * @return array{input_style: string, label_style: string}
     */
    private function inputs(): array
    {
        return [
            'input_style' => $this->enum('input_style', ElementRegistry::CHECKOUT_INPUT_STYLES),
            'label_style' => $this->enum('label_style', ElementRegistry::CHECKOUT_LABEL_STYLES),
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function fields(string $type): array
    {
        $known = ElementRegistry::CHECKOUT_PART_FIELDS[$type];
        $max = ElementRegistry::LIST_TRANSLATABLE[$type]['fields'];
        $fields = $this->list('fields', ElementRegistry::LIST_LIMITS["{$type}.fields"], function (array $field, string $path) use ($known, $max) {
            $id = is_string($field['id'] ?? null) ? $field['id'] : '';
            if (! isset($known[$id])) {
                $this->fail("{$path}.id", 'Choose one of: '.implode(', ', array_keys($known)).'.');
            }
            $hidden = $this->boolOf($field['hidden'] ?? false, "{$path}.hidden");
            if ($hidden && ! in_array($id, ElementRegistry::CHECKOUT_OPTIONAL_FIELDS, true)) {
                $this->fail("{$path}.hidden", 'An order cannot be placed without this field, so it always shows.');
            }

            return [
                'width' => $this->enumOf($field['width'] ?? ($known[$id] ?? 'full'), "{$path}.width", ElementRegistry::CHECKOUT_FIELD_WIDTHS, 'full'),
                'phone_width' => $this->enumOf($field['phone_width'] ?? 'full', "{$path}.phone_width", ElementRegistry::CHECKOUT_FIELD_PHONE_WIDTHS, 'full'),
                'label' => $this->text($field['label'] ?? null, "{$path}.label", 0, $max['label']),
                'placeholder' => $this->text($field['placeholder'] ?? null, "{$path}.placeholder", 0, $max['placeholder']),
                'help' => $this->text($field['help'] ?? null, "{$path}.help", 0, $max['help']),
                'hidden' => $hidden,
            ];
        });
        $given = array_column($fields, 'id');

        return [...$fields, ...array_values(array_filter(ElementRegistry::checkoutPartFields($type), fn (array $field) => ! in_array($field['id'], $given, true)))];
    }

    /**
     * CB3: the store's own input.
     *
     * @return array<string, mixed>
     */
    private function ownField(): array
    {
        $texts = [...ElementRegistry::TRANSLATABLE['checkout_field'], 'options.label' => ElementRegistry::LIST_TRANSLATABLE['checkout_field']['options']['label']];
        $field = $this->formField([...$this->defaults, ...$this->props], '', ElementRegistry::CHECKOUT_FIELD_KINDS, fn (string $key) => $texts[$key]);
        $kind = $field['kind'];
        $isText = in_array($kind, ['text', 'textarea'], true);

        $minLength = $isText ? $this->length($this->raw('min_length'), 'min_length') : null;
        if ($minLength !== null && $minLength > ($field['max_length'] ?? ElementRegistry::FORM_DEFAULT_MAX_LENGTH[$kind])) {
            $this->fail('min_length', 'The fewest characters must not be above the most.');
        }
        $readOnly = in_array($kind, ['text', 'textarea', 'number'], true) && $this->bool('read_only');
        $default = in_array($kind, ElementRegistry::CHECKOUT_FIELD_DEFAULT_KINDS, true) ? $this->defaultValue($field) : '';
        if ($default === '' && ($readOnly || $kind === 'hidden')) {
            $this->fail('default_value', $kind === 'hidden' ? 'Enter the value to send with the order.' : 'Enter the value shoppers see: they cannot change it.');
        }

        return [
            ...$field,
            // Shoppers never fill these in, so they are never missing.
            'required' => $field['required'] && ! $readOnly && ! in_array($kind, ['hidden', 'label'], true),
            'min_length' => $minLength,
            'searchable' => $kind === 'select' && $this->bool('searchable'),
            'default_value' => $default,
            'read_only' => $readOnly,
            ...$this->inputs(),
            'place' => $this->enum('place', ElementRegistry::CHECKOUT_FIELD_PLACES),
            'width' => $this->enum('width', ElementRegistry::CHECKOUT_FIELD_WIDTHS),
            'phone_width' => $this->enum('phone_width', ElementRegistry::CHECKOUT_FIELD_PHONE_WIDTHS),
        ];
    }

    /**
     * The value the input starts with: an option's id for a choice, a number, or text.
     *
     * @param  array<string, mixed>  $field
     */
    private function defaultValue(array $field): string
    {
        $value = $this->text($this->raw('default_value'), 'default_value', 0, ElementRegistry::CHECKOUT_FIELD_DEFAULT_MAX);
        if ($value === '') {
            return '';
        }
        $valid = match ($field['kind']) {
            'select', 'radio' => in_array($value, array_column($field['options'], 'id'), true),
            'number' => preg_match(FormAnswers::NUMBER_PATTERN, $value) === 1,
            default => true,
        };
        if (! $valid) {
            // The option it named is gone: start empty rather than refuse the design.
            if ($field['kind'] !== 'number') {
                return '';
            }
            $this->fail('default_value', 'Enter a number (at most 2 decimals).');
        }

        return $value;
    }
}
