<?php

namespace App\Modules\Storefront\Domain\Builder;

/**
 * B22b: props of the product page's own blocks (ElementRegistry::PRODUCT) for
 * BuilderDocumentSchema, like the other normalizers: missing keys take the registry defaults,
 * unknown keys dropped, each value checked. Lists of choices (`product_meta.fields`,
 * `product_details.sections`) keep the given order without repeats and need at least one entry.
 */
final class ProductElementProps extends ElementProps
{
    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    public function normalize(string $type, array $props): array
    {
        $this->start($type, $props);

        return match ($type) {
            'product_gallery' => [
                'thumbnails' => $this->enum('thumbnails', ElementRegistry::PRODUCT_GALLERY_THUMBNAILS),
                'zoom' => $this->bool('zoom'),
                'badges' => $this->bool('badges'),
            ],
            'product_title' => ['tag' => $this->enum('tag', ElementRegistry::PRODUCT_TITLE_TAGS)],
            'product_rating' => ['show_count' => $this->bool('show_count')],
            'product_price' => ['show_savings' => $this->bool('show_savings')],
            'product_buy' => [
                'show_quantity' => $this->bool('show_quantity'),
                'show_whatsapp' => $this->bool('show_whatsapp'),
                'full_width_button' => $this->bool('full_width_button'),
            ],
            'product_meta' => ['fields' => $this->choices('fields', ElementRegistry::PRODUCT_META_FIELDS)],
            'product_details' => [
                'layout' => $this->enum('layout', ElementRegistry::PRODUCT_DETAILS_LAYOUTS),
                'sections' => $this->choices('sections', ElementRegistry::PRODUCT_DETAILS_SECTIONS),
            ],
            'product_related', 'product_recently_viewed' => [
                'title' => $this->text($this->raw('title'), 'title', 0, ElementRegistry::TRANSLATABLE[$type]['title']),
            ],
            default => [],
        };
    }

    /**
     * A non-empty list of distinct values of `$allowed`, in the given order.
     *
     * @param  list<string>  $allowed
     * @return list<string>
     */
    private function choices(string $key, array $allowed): array
    {
        $value = $this->raw($key);
        if (is_array($value) && array_is_list($value) && $value !== []
            && count(array_unique($value, SORT_REGULAR)) === count($value)
            && array_diff(array_map(fn ($v) => is_string($v) ? $v : '', $value), $allowed) === []) {
            /** @var list<string> $value */
            return $value;
        }
        $this->fail($key, 'Choose one or more of: '.implode(', ', $allowed).' (each once).');

        return $this->defaults[$key];
    }
}
