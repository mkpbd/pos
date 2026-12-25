<?php

namespace App\Modules\Storefront\Domain\Builder;

/**
 * PP1: props of the blog post page's own parts (ElementRegistry::POST) and of the "page not
 * found" page's (ElementRegistry::NOT_FOUND) for BuilderDocumentSchema, like the other
 * normalizers: missing keys take the registry defaults, unknown keys dropped, each value checked.
 * What a part shows and says only — the post itself always comes from the blog.
 */
final class PagePartsElementProps extends ElementProps
{
    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    public function normalize(string $type, array $props): array
    {
        $this->start($type, $props);

        return match ($type) {
            'post_header' => [
                'show_breadcrumbs' => $this->bool('show_breadcrumbs'),
                'show_category' => $this->bool('show_category'),
                'show_title' => $this->bool('show_title'),
                'show_meta' => $this->bool('show_meta'),
            ],
            'post_navigation' => ['show_filed' => $this->bool('show_filed'), 'show_adjacent' => $this->bool('show_adjacent')],
            'post_related' => ['title' => $this->own($type, 'title')],
            'not_found_text' => [
                'show_code' => $this->bool('show_code'),
                'heading' => $this->own($type, 'heading'),
                'text' => $this->own($type, 'text'),
            ],
            'not_found_links' => [
                'show_shop' => $this->bool('show_shop'),
                'shop_label' => $this->own($type, 'shop_label'),
                'show_home' => $this->bool('show_home'),
                'home_label' => $this->own($type, 'home_label'),
            ],
            default => [],
        };
    }

    /** A translatable text of the part ('' = the standard words). */
    private function own(string $type, string $key): string
    {
        return $this->text($this->raw($key), $key, 0, ElementRegistry::TRANSLATABLE[$type][$key]);
    }
}
