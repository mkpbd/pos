<?php

namespace App\Modules\Storefront\Domain\Builder;

/**
 * CP1: props of the cart page's own parts (ElementRegistry::CART) for BuilderDocumentSchema, like
 * the other normalizers: missing keys take the registry defaults, unknown keys dropped, each value
 * checked. How a part looks and what it says only — the cart itself (products, prices, discounts,
 * coupon, totals) always comes from the shopper's own cart as the server prices it.
 */
final class CartElementProps extends ElementProps
{
    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    public function normalize(string $type, array $props): array
    {
        $this->start($type, $props);

        return match ($type) {
            'cart_items' => [
                'show_count' => $this->bool('show_count'),
                'empty_text' => $this->own($type, 'empty_text'),
                'empty_button' => $this->own($type, 'empty_button'),
                'show_recent' => $this->bool('show_recent'),
            ],
            'cart_progress', 'cart_coupon' => ['box' => $this->box()],
            'cart_totals' => [
                'title' => $this->own($type, 'title'),
                'show_title' => $this->bool('show_title'),
                'box' => $this->box(),
            ],
            'cart_checkout' => [
                'label' => $this->own($type, 'label'),
                'show_continue' => $this->bool('show_continue'),
                'continue_label' => $this->own($type, 'continue_label'),
                'box' => $this->box(),
            ],
            default => [],
        };
    }

    /** A translatable text of the part ('' = the standard words). */
    private function own(string $type, string $key): string
    {
        return $this->text($this->raw($key), $key, 0, ElementRegistry::TRANSLATABLE[$type][$key]);
    }

    private function box(): string
    {
        return $this->enum('box', ElementRegistry::CHECKOUT_PART_BOXES);
    }
}
