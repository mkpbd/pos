<?php

namespace App\Modules\Storefront\Domain\Builder;

/**
 * OP1: props of the order page's own parts (ElementRegistry::ORDER) for BuilderDocumentSchema,
 * like the other normalizers: missing keys take the registry defaults, unknown keys dropped, each
 * value checked. How a part looks and what it says only — the order itself (products, amounts,
 * payment, addresses, status) always comes from the shopper's own order.
 *
 * `fields`: what a part shows, in the design's order. A standard entry (ORDER_PART_FIELDS) is there
 * exactly once — one missing from the list is added at its end — with its own words ('' = the
 * standard ones) and can be `hidden`, unless it is all the part is for (ORDER_FIXED_FIELDS). Any
 * other id is a line of text of the store's own.
 */
final class OrderElementProps extends ElementProps
{
    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    public function normalize(string $type, array $props): array
    {
        $this->start($type, $props);
        $fields = ['fields' => $this->fields($type)];

        return match ($type) {
            'order_heading' => [
                'align' => $this->enum('align', ElementRegistry::ORDER_ALIGNS),
                'later_title' => $this->own($type, 'later_title'),
                'box' => $this->enum('box', ElementRegistry::CHECKOUT_PART_BOXES),
                ...$fields,
            ],
            'order_payment', 'order_delivery' => [...$this->heading($type), ...$fields],
            'order_items' => [
                ...$this->heading($type),
                'show_image' => $this->bool('show_image'),
                'show_variant' => $this->bool('show_variant'),
                'show_sku' => $this->bool('show_sku'),
                'show_quantity' => $this->bool('show_quantity'),
                ...$fields,
            ],
            'order_totals' => [
                ...$this->heading($type),
                'subtotal_label' => $this->own($type, 'subtotal_label'),
                'tax_label' => $this->own($type, 'tax_label'),
                'delivery_label' => $this->own($type, 'delivery_label'),
                'total_label' => $this->own($type, 'total_label'),
                ...$fields,
            ],
            'order_address' => [...$this->heading($type), 'pickup_title' => $this->own($type, 'pickup_title'), ...$fields],
            'order_timeline' => [
                ...$this->heading($type),
                'show_dates' => $this->bool('show_dates'),
                'newest_first' => $this->bool('newest_first'),
                'accent_color' => $this->nullableColor('accent_color'),
                ...$fields,
            ],
            default => [],
        };
    }

    /** A translatable text of the part ('' = the standard words). */
    private function own(string $type, string $key): string
    {
        return $this->text($this->raw($key), $key, 0, ElementRegistry::TRANSLATABLE[$type][$key]);
    }

    /**
     * @return array{title: string, show_title: bool, box: string}
     */
    private function heading(string $type): array
    {
        return [
            'title' => $this->own($type, 'title'),
            'show_title' => $this->bool('show_title'),
            'box' => $this->enum('box', ElementRegistry::CHECKOUT_PART_BOXES),
        ];
    }

    /**
     * @return list<array{id: string, label: string, hidden: bool}>
     */
    private function fields(string $type): array
    {
        $known = ElementRegistry::ORDER_PART_FIELDS[$type];
        $max = ElementRegistry::LIST_TRANSLATABLE[$type]['fields']['label'];
        $fields = $this->list('fields', ElementRegistry::LIST_LIMITS["{$type}.fields"], function (array $field, string $path) use ($known, $max) {
            $standard = in_array($field['id'] ?? null, $known, true);
            // A line of the store's own is taken out, not hidden.
            $hidden = $standard && $this->boolOf($field['hidden'] ?? false, "{$path}.hidden");
            if ($hidden && in_array($field['id'], ElementRegistry::ORDER_FIXED_FIELDS, true)) {
                $this->fail("{$path}.hidden", 'This is what the part is for, so it always shows. Delete the part instead.');
            }

            return ['label' => $this->text($field['label'] ?? null, "{$path}.label", $standard ? 0 : 1, $max), 'hidden' => $hidden];
        });
        $given = array_column($fields, 'id');
        if (count(array_diff($given, $known)) > ElementRegistry::ORDER_LINES_MAX) {
            $this->fail('fields', 'Add at most '.ElementRegistry::ORDER_LINES_MAX.' lines of your own.');
        }

        return [...$fields, ...array_values(array_filter(ElementRegistry::orderPartFields($type), fn (array $field) => ! in_array($field['id'], $given, true)))];
    }
}
