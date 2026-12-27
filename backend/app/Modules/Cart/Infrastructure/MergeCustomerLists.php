<?php

namespace App\Modules\Cart\Infrastructure;

use App\Modules\Cart\Domain\CartRules;
use App\Modules\Customers\Application\Contracts\CustomerMergeStep;
use Illuminate\Support\Facades\DB;

/**
 * CU1c: the cart and wishlist of a merged customer. Products the kept customer does not have
 * yet are added to its own lists (up to their usual size); carts that became orders just move.
 */
class MergeCustomerLists implements CustomerMergeStep
{
    public function tables(): array
    {
        return ['carts', 'wishlists'];
    }

    public function counts(string $fromId): array
    {
        return [
            'carts' => DB::table('cart_items as i')->join('carts as c', 'c.id', '=', 'i.cart_id')->where('c.customer_id', $fromId)->whereNull('c.converted_order_id')->count(),
            'wishlists' => DB::table('wishlist_items as i')->join('wishlists as w', 'w.id', '=', 'i.wishlist_id')->where('w.customer_id', $fromId)->count(),
        ];
    }

    public function lock(array $customerIds): void {}

    public function merge(string $fromId, string $intoId): void
    {
        DB::table('carts')->where('customer_id', $fromId)->whereNotNull('converted_order_id')->update(['customer_id' => $intoId]);
        $this->mergeList('carts', 'cart_items', 'cart_id', ['variant_id'], CartRules::MAX_LINES, $fromId, $intoId);
        $this->mergeList('wishlists', 'wishlist_items', 'wishlist_id', ['product_id', 'variant_id'], CartRules::MAX_WISHLIST_ITEMS, $fromId, $intoId);
    }

    /** @param list<string> $same columns that make two items the same */
    private function mergeList(string $lists, string $items, string $key, array $same, int $max, string $fromId, string $intoId): void
    {
        $active = fn (string $customerId) => DB::table($lists)->where('customer_id', $customerId)
            ->when($lists === 'carts', fn ($q) => $q->whereNull('converted_order_id'))
            ->lockForUpdate()->value('id');
        $from = $active($fromId);
        if ($from === null) {
            return;
        }
        $into = $active($intoId);
        if ($into === null) {
            DB::table($lists)->where('id', $from)->update(['customer_id' => $intoId]);

            return;
        }

        $room = max(0, $max - DB::table($items)->where($key, $into)->count());
        $new = DB::table("{$items} as i")->where("i.{$key}", $from)
            ->whereNotExists(function ($q) use ($items, $key, $same, $into) {
                $q->from("{$items} as k")->where("k.{$key}", $into);
                foreach ($same as $column) {
                    $q->whereRaw("k.{$column} IS NOT DISTINCT FROM i.{$column}");
                }
            })
            ->orderByDesc('i.created_at')->orderByDesc('i.id')->limit($room)->pluck('i.id')->all();
        DB::table($items)->whereIn('id', $new)->update([$key => $into]);
        DB::table($lists)->where('id', $from)->delete();
    }
}
