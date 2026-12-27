<?php

namespace App\Modules\LiveChat\Application\Queries;

use App\Modules\LiveChat\Application\Services\ChatPictures;
use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use App\Modules\OnlineCatalog\Application\Contracts\StorefrontCatalog;
use App\Modules\Orders\Application\Contracts\ChatOrders;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * LC1b: the cards of live chat messages as they are now — today's price of a product, today's
 * status of an order. `product` or `order` is null when it is no longer there.
 *
 * A guest only claims a phone number, and an order's number with that phone opens the order's
 * tracking page: a shopper sees the whole number only when the order is their own account's.
 */
final class ChatCards
{
    public function __construct(
        private readonly StorefrontCatalog $catalog,
        private readonly ChatOrders $orders,
        private readonly OrganizationDirectory $organizations,
        private readonly TenantContext $tenant,
        private readonly ChatPictures $pictures,
    ) {}

    /**
     * @param  list<LiveChatMessage>  $messages
     * @param  ?LiveChat  $shopper  the chat, when the cards are for its shopper
     * @return array<string, array<string, mixed>> keyed by message id
     */
    public function of(array $messages, ?LiveChat $shopper = null): array
    {
        $ids = ['product' => [], 'order' => []];
        foreach ($messages as $message) {
            $type = $message->attachment['type'] ?? null;
            if (isset($ids[$type])) {
                $ids[$type][] = (string) $message->attachment['id'];
            }
        }
        $products = $this->products($ids['product']);
        $orders = $ids['order'] === [] ? [] : $this->orders->cards(array_values(array_unique($ids['order'])));

        $cards = [];
        foreach ($messages as $message) {
            $attachment = $message->attachment;
            if ($attachment === null) {
                continue;
            }
            $cards[$message->id] = match ($attachment['type']) {
                'product' => ['type' => 'product', 'product' => $products[$attachment['id']] ?? null],
                'order' => ['type' => 'order', 'order' => self::order($orders[$attachment['id']] ?? null, $shopper)],
                default => ['type' => 'image', 'image' => ['url' => $this->pictures->url($message), 'width' => (int) $attachment['width'], 'height' => (int) $attachment['height']]],
            };
        }

        return $cards;
    }

    /**
     * Products on sale in the store, for the picker.
     *
     * @return list<array<string, mixed>>
     */
    public function search(string $words, int $limit = 8): array
    {
        $currency = $this->currency();

        return array_map(fn (array $card) => ['id' => $card['id']] + self::product($card, $currency),
            $this->catalog->listing(['q' => $words, 'per_page' => $limit])['data']);
    }

    /** @param list<string> $ids
     * @return array<string, array<string, mixed>> live products only, keyed by id
     */
    public function products(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $currency = $this->currency();
        $cards = [];
        foreach ($this->catalog->productCards(array_values(array_unique($ids))) as $card) {
            $cards[$card['id']] = self::product($card, $currency);
        }

        return $cards;
    }

    /**
     * `price`: what is paid now (a live promotion's price); `price_max` only for a range;
     * `regular_price`: the crossed-out one.
     *
     * @param  array<string, mixed>  $card
     * @return array<string, mixed>
     */
    private static function product(array $card, string $currency): array
    {
        $promotion = $card['promotion']['price'] ?? null;
        $promotion = is_string($promotion) && Decimal::compare($promotion, (string) $card['price']) < 0 ? $promotion : null;
        $range = Decimal::compare((string) $card['price_max'], (string) $card['price']) > 0;

        return [
            'slug' => $card['slug'],
            'name' => $card['name'],
            'image_url' => $card['image']['url'] ?? null,
            'price' => $promotion ?? $card['price'],
            'price_max' => $promotion === null && $range ? $card['price_max'] : null,
            'regular_price' => $promotion !== null ? $card['price'] : ($card['on_sale'] && ! $range ? $card['compare_at_price'] : null),
            'currency' => $currency,
            'in_stock' => (bool) $card['in_stock'],
        ];
    }

    /**
     * @param  array{number: string, status: string, status_label: string, fulfilment: string, placed_at: string, customer_id: ?string}|null  $order
     * @return array{number: string, status: string, status_label: string, fulfilment: string, placed_at: string, own: bool}|null
     */
    private static function order(?array $order, ?LiveChat $shopper): ?array
    {
        if ($order === null) {
            return null;
        }
        $own = $shopper === null || ($shopper->signed_in && $shopper->customer_id !== null && $order['customer_id'] === $shopper->customer_id);

        return [
            'number' => $own ? $order['number'] : '…'.mb_substr($order['number'], -3),
            'status' => $order['status'],
            'status_label' => $order['status_label'],
            'fulfilment' => $order['fulfilment'],
            'placed_at' => $order['placed_at'],
            'own' => $own,
        ];
    }

    private function currency(): string
    {
        return $this->organizations->summary($this->tenant->requireOrganization())['base_currency'] ?? 'BDT';
    }
}
