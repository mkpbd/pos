<?php

namespace App\Modules\Storefront\Domain\Builder;

/**
 * LP1: props of a listing page's own parts (ElementRegistry::LISTING) for BuilderDocumentSchema,
 * like the other normalizers: missing keys take the registry defaults, unknown keys dropped, each
 * value checked. What a part shows and how only — the products, their prices, the filters on
 * offer and the counts always come from the store's own listing of the page (the category, the
 * brand, the search words), as the server answers it.
 */
final class ListingElementProps extends ElementProps
{
    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    public function normalize(string $type, array $props): array
    {
        $this->start($type, $props);

        return match ($type) {
            'listing_header' => [
                'show_breadcrumbs' => $this->bool('show_breadcrumbs'),
                'show_banner' => $this->bool('show_banner'),
                'show_heading' => $this->bool('show_heading'),
                'description' => $this->enum('description', ElementRegistry::LISTING_DESCRIPTIONS),
                'subcategories' => $this->enum('subcategories', ElementRegistry::LISTING_SUBCATEGORIES),
            ],
            'listing_filters' => [
                'filters' => $this->filters(),
                'layout' => $this->enum('layout', ElementRegistry::LISTING_FILTER_LAYOUTS),
                'box' => $this->box(),
            ],
            'listing_toolbar' => [
                'show_count' => $this->bool('show_count'),
                'show_sort' => $this->bool('show_sort'),
                'show_per_page' => $this->bool('show_per_page'),
                'show_view' => $this->bool('show_view'),
                'box' => $this->box(),
            ],
            'listing_products' => [
                'sort_default' => $this->enum('sort_default', ElementRegistry::LISTING_SORTS),
                'per_page' => $this->perPage(),
                'columns' => $this->listingColumns(),
                'pagination' => $this->enum('pagination', ElementRegistry::LISTING_PAGINATIONS),
            ],
            default => [],
        };
    }

    /**
     * Each filter group on or off (a group left out is on).
     *
     * @return array<string, bool>
     */
    private function filters(): array
    {
        $filters = $this->raw('filters');
        if (! is_array($filters)) {
            $this->fail('filters', 'The filters are {'.implode(', ', ElementRegistry::LISTING_FILTERS).'}.');
            $filters = [];
        }
        $result = [];
        foreach (ElementRegistry::LISTING_FILTERS as $filter) {
            $result[$filter] = $this->boolOf($filters[$filter] ?? true, "filters.{$filter}", true);
        }

        return $result;
    }

    private function perPage(): int
    {
        $perPage = $this->raw('per_page');
        if (in_array($perPage, ElementRegistry::LISTING_PER_PAGE, true)) {
            return $perPage;
        }
        $this->fail('per_page', 'Choose 12, 24, 36 or 48 products per page.');

        return $this->defaults['per_page'];
    }

    /**
     * Products in a row on each device.
     *
     * @return array<string, int>
     */
    private function listingColumns(): array
    {
        $columns = $this->raw('columns');
        if (! is_array($columns)) {
            $this->fail('columns', 'The columns are {desktop, tablet, mobile}.');
            $columns = [];
        }
        $result = [];
        foreach (ElementRegistry::LISTING_COLUMNS as $device => $choices) {
            $value = $columns[$device] ?? $this->defaults['columns'][$device];
            if (! in_array($value, $choices, true)) {
                $this->fail("columns.{$device}", 'Choose one of: '.implode(', ', $choices).'.');
                $value = $this->defaults['columns'][$device];
            }
            $result[$device] = $value;
        }

        return $result;
    }

    private function box(): string
    {
        return $this->enum('box', ElementRegistry::CHECKOUT_PART_BOXES);
    }
}
