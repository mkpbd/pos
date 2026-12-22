<?php

namespace App\Modules\Cart\Application\Actions;

use App\Modules\Cart\Application\Events\ProductAddedFromBuilderPage;
use App\Modules\Cart\Application\Services\CartPricer;
use App\Modules\Cart\Domain\CartOwner;
use App\Modules\Cart\Domain\CartRules;
use App\Modules\Cart\Infrastructure\Models\Cart;
use App\Modules\Cart\Infrastructure\Models\CartItem;
use App\Modules\OnlineCatalog\Application\Contracts\StorefrontCatalog;
use App\Modules\Promotions\Domain\CouponCode;
use App\Modules\Promotions\Domain\CouponReason;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Changes to the current visitor's cart. Every change runs in a transaction with the cart
 * row locked; the cart is created on the first add (a guest then gets a new cookie token).
 *
 * Adding or changing a quantity checks the live catalog: the variant must be purchasable
 * (VARIANT_NOT_PURCHASABLE), in stock (OUT_OF_STOCK) and the line may not exceed what the
 * fulfilment store has (INSUFFICIENT_STOCK, details.max_quantity). Whole units only unless
 * the unit allows decimals; at most 999 per line and 50 lines (CART_FULL).
 *
 * One coupon per cart (E8b): applying checks the code against the cart as it is now and
 * refuses it with 422 COUPON_INVALID (details.reason) unless it is valid; a valid coupon that
 * an automatic promotion beats is kept (`better_offer`).
 */
class ShoppingCart
{
    public function __construct(
        private readonly StorefrontCatalog $catalog,
        private readonly CartPricer $pricer,
    ) {}

    public function find(CartOwner $owner): ?Cart
    {
        return $this->query($owner)?->first();
    }

    /**
     * @param  array<string, mixed>|null  $builder  B15: the builder page the product was added from
     *                                              (sanitized; kept on the cart, the last one wins)
     * @return array{0: Cart, 1: ?string} the cart and, when a guest cart was created, its new cookie token
     */
    public function add(CartOwner $owner, string $variantId, string $quantity, ?array $builder = null): array
    {
        $quantity = Decimal::round($quantity, 3);
        $variant = $this->catalog->variantsForCart([$variantId])[$variantId] ?? null;

        $result = DB::transaction(function () use ($owner, $variantId, $quantity, $variant, $builder) {
            [$cart, $token] = $this->lockOrCreate($owner);
            /** @var CartItem|null $line */
            $line = $cart->items()->where('variant_id', $variantId)->first();
            if ($line === null && $cart->items()->count() >= CartRules::MAX_LINES) {
                throw new BusinessRuleViolation('CART_FULL', 'Your cart is full ('.CartRules::MAX_LINES.' different products). Remove something to add more.', ['max_lines' => CartRules::MAX_LINES]);
            }

            $total = $line === null ? $quantity : Decimal::add((string) $line->quantity, $quantity, 3);
            $this->assertQuantity($variant, $total, $line === null ? '0' : (string) $line->quantity);

            if ($line === null) {
                $cart->items()->create(['variant_id' => $variantId, 'quantity' => $total]);
            } else {
                $line->update(['quantity' => $total]);
            }
            if ($builder !== null) {
                $cart->builder_attribution = $builder;
            }
            $this->touch($cart);

            return [$cart, $token];
        });
        // B13: an add-to-cart for the A/B test versions the shopper saw on that page.
        if (is_array($builder['experiments'] ?? null) && $builder['experiments'] !== []) {
            event(new ProductAddedFromBuilderPage($result[0]->organization_id, (string) $builder['document_id'], $builder['device'] ?? null, $builder['experiments']));
        }

        return $result;
    }

    public function update(CartOwner $owner, string $itemId, string $quantity): Cart
    {
        $quantity = Decimal::round($quantity, 3);

        return DB::transaction(function () use ($owner, $itemId, $quantity) {
            $cart = $this->lockExisting($owner);
            /** @var CartItem $line */
            $line = $cart->items()->findOrFail($itemId);
            $variant = $this->catalog->variantsForCart([$line->variant_id])[$line->variant_id] ?? null;
            $this->assertQuantity($variant, $quantity, '0');

            $line->update(['quantity' => $quantity]);
            $this->touch($cart);

            return $cart;
        });
    }

    public function remove(CartOwner $owner, string $itemId): Cart
    {
        return DB::transaction(function () use ($owner, $itemId) {
            $cart = $this->lockExisting($owner);
            $cart->items()->findOrFail($itemId)->delete();
            $this->touch($cart);

            return $cart;
        });
    }

    public function clear(CartOwner $owner): void
    {
        DB::transaction(function () use ($owner) {
            $this->query($owner)?->lockForUpdate()->first()?->delete();
        });
    }

    /**
     * Puts a coupon on the cart (replacing any other) when it is valid for the cart now.
     *
     * @throws BusinessRuleViolation COUPON_INVALID with details.reason (and details.min_subtotal)
     */
    public function applyCoupon(CartOwner $owner, string $code): Cart
    {
        $code = CouponCode::normalize($code);

        return DB::transaction(function () use ($owner, $code) {
            $cart = $this->query($owner)?->lockForUpdate()->first();
            $quote = $this->pricer->quote($cart, null, $code)['promotions'];
            $reason = CouponReason::tryFrom((string) ($quote->coupon['reason'] ?? ''));
            if ($cart === null || ! $cart->items()->exists()) {
                $reason = $reason === CouponReason::NotFound ? $reason : CouponReason::NotApplicable;
            }
            if ($reason !== null && $reason->rejects()) {
                $details = ['reason' => $reason->value, 'code' => $code];
                if ($reason === CouponReason::MinSubtotal) {
                    $details['min_subtotal'] = $quote->couponMinSubtotal;
                }

                throw new BusinessRuleViolation('COUPON_INVALID', $quote->coupon['message'] ?? $reason->message(), $details);
            }

            /** @var Cart $cart */
            $cart->forceFill(['coupon_code' => $code])->save();
            $this->touch($cart);

            return $cart;
        });
    }

    public function removeCoupon(CartOwner $owner): ?Cart
    {
        return DB::transaction(function () use ($owner) {
            $cart = $this->query($owner)?->lockForUpdate()->first();
            if ($cart !== null && $cart->coupon_code !== null) {
                $cart->forceFill(['coupon_code' => null])->save();
            }

            return $cart;
        });
    }

    /**
     * The owner's active cart locked for checkout (call inside the placement transaction), or
     * null when there is none.
     */
    public function lockForCheckout(CartOwner $owner): ?Cart
    {
        return $this->query($owner)?->lockForUpdate()->first();
    }

    /**
     * Marks a locked cart as turned into the order: its lines are deleted and the row keeps
     * the link, so the shopper starts with an empty cart.
     */
    public function markConverted(Cart $cart, string $orderId): void
    {
        $cart->items()->delete();
        $cart->forceFill(['converted_order_id' => $orderId])->save();
    }

    /**
     * Moves a guest cart's lines into the customer's cart: quantities are summed and capped
     * at what the fulfilment store has (and 999); lines beyond the 50-line limit are left out
     * and count as capped. The guest cart is deleted.
     *
     * @return array{merged_lines: int, capped_lines: int}
     */
    public function merge(string $guestToken, string $customerId): array
    {
        return DB::transaction(function () use ($guestToken, $customerId) {
            $guest = $this->query(CartOwner::guest($guestToken))?->lockForUpdate()->first();
            if ($guest === null) {
                return ['merged_lines' => 0, 'capped_lines' => 0];
            }

            [$cart] = $this->lockOrCreate(CartOwner::customer($customerId));
            $guestLines = $guest->items()->orderBy('created_at')->orderBy('id')->get();
            $existing = $cart->items()->get()->keyBy('variant_id');
            $variants = $this->catalog->variantsForCart($guestLines->pluck('variant_id')->all());

            $merged = 0;
            $capped = 0;
            foreach ($guestLines as $guestLine) {
                /** @var CartItem $guestLine */
                $line = $existing->get($guestLine->variant_id);
                if ($line === null && $existing->count() >= CartRules::MAX_LINES) {
                    $capped++;

                    continue;
                }

                $max = $variants[$guestLine->variant_id]['max_quantity'] ?? null;
                [$quantity, $wasCapped] = CartRules::merged($line === null ? '0' : (string) $line->quantity, (string) $guestLine->quantity, $max);
                if ($line === null) {
                    $existing->put($guestLine->variant_id, $cart->items()->create(['variant_id' => $guestLine->variant_id, 'quantity' => $quantity]));
                } else {
                    $line->update(['quantity' => $quantity]);
                }
                $merged++;
                $capped += $wasCapped ? 1 : 0;
            }

            // The guest's coupon follows unless the customer's cart already has one.
            if ($cart->coupon_code === null && $guest->coupon_code !== null) {
                $cart->forceFill(['coupon_code' => $guest->coupon_code])->save();
            }
            $guest->delete();
            $this->touch($cart);

            return ['merged_lines' => $merged, 'capped_lines' => $capped];
        });
    }

    /**
     * Adds several lines at once (re-order, E9), never failing as a whole: each line is added
     * to the line of the same variant (quantities summed, capped at what the fulfilment store
     * has and at 999) or skipped — `unavailable` (not purchasable any more), `out_of_stock`,
     * `limit` (cart full, or the line already holds all that can be added). The cart is only
     * created when something is added.
     *
     * @param  list<array{variant_id: string, quantity: string, name: string}>  $lines
     * @return array{cart: ?Cart, added: list<array{variant_id: string, name: string, quantity: string}>, skipped: list<array{name: string, reason: string}>}
     */
    public function addLines(CartOwner $owner, array $lines): array
    {
        $variants = $this->catalog->variantsForCart(array_values(array_unique(array_column($lines, 'variant_id'))));

        return DB::transaction(function () use ($owner, $lines, $variants) {
            $cart = $this->query($owner)?->lockForUpdate()->first();
            $existing = $cart === null ? collect() : $cart->items()->get()->keyBy('variant_id');
            $added = [];
            $skipped = [];

            foreach ($lines as $line) {
                $variant = $variants[$line['variant_id']] ?? null;
                if ($variant === null || ! $variant['purchasable']) {
                    $skipped[] = ['name' => $line['name'], 'reason' => 'unavailable'];

                    continue;
                }
                if (! $variant['in_stock'] || ($variant['max_quantity'] !== null && Decimal::compare($variant['max_quantity'], '0') <= 0)) {
                    $skipped[] = ['name' => $line['name'], 'reason' => 'out_of_stock'];

                    continue;
                }
                /** @var CartItem|null $item */
                $item = $existing->get($line['variant_id']);
                if ($item === null && $existing->count() >= CartRules::MAX_LINES) {
                    $skipped[] = ['name' => $line['name'], 'reason' => 'limit'];

                    continue;
                }

                $before = $item === null ? '0' : Decimal::round((string) $item->quantity, 3);
                $requested = Decimal::round($line['quantity'], 3);
                if (! $variant['allow_decimal'] && ! Decimal::isWhole($requested)) {
                    // The unit stopped allowing decimals since: whole units only, at least one.
                    $whole = explode('.', $requested)[0];
                    $requested = Decimal::round(Decimal::compare($whole, '1') < 0 ? '1' : $whole, 3);
                }
                [$quantity] = CartRules::merged($before, $requested, $variant['max_quantity']);
                $delta = Decimal::sub($quantity, $before, 3);
                if (Decimal::compare($delta, '0') <= 0) {
                    $skipped[] = ['name' => $line['name'], 'reason' => 'limit'];

                    continue;
                }

                if ($cart === null) {
                    [$cart] = $this->lockOrCreate($owner);
                }
                if ($item === null) {
                    $existing->put($line['variant_id'], $cart->items()->create(['variant_id' => $line['variant_id'], 'quantity' => $quantity]));
                } else {
                    $item->update(['quantity' => $quantity]);
                }
                $added[] = ['variant_id' => $line['variant_id'], 'name' => $line['name'], 'quantity' => CartRules::display($delta)];
            }

            if ($cart !== null && $added !== []) {
                $this->touch($cart);
            }

            return ['cart' => $cart, 'added' => $added, 'skipped' => $skipped];
        });
    }

    /**
     * @param  array<string, mixed>|null  $variant  catalog data of the line's variant
     */
    private function assertQuantity(?array $variant, string $quantity, string $alreadyInCart): void
    {
        if ($variant === null || ! $variant['purchasable']) {
            throw new BusinessRuleViolation('VARIANT_NOT_PURCHASABLE', 'This product is not available for sale.');
        }
        if (! $variant['in_stock']) {
            throw new BusinessRuleViolation('OUT_OF_STOCK', 'This product is out of stock.');
        }
        if (! $variant['allow_decimal'] && ! Decimal::isWhole($quantity)) {
            throw ValidationException::withMessages(['quantity' => [__('This product is sold in whole units.')]]);
        }
        if (Decimal::compare($quantity, CartRules::MAX_QUANTITY) > 0) {
            throw ValidationException::withMessages(['quantity' => [__('You can order at most :max of a product.', ['max' => CartRules::MAX_QUANTITY])]]);
        }
        $max = $variant['max_quantity'];
        if ($max !== null && Decimal::compare($quantity, $max) > 0) {
            throw new BusinessRuleViolation(
                'INSUFFICIENT_STOCK',
                'Only '.CartRules::display($max).' available.',
                ['max_quantity' => $max, 'in_cart' => CartRules::display($alreadyInCart)],
            );
        }
    }

    /**
     * @return Builder<Cart>|null null for a guest without a token
     */
    private function query(CartOwner $owner): ?Builder
    {
        if (! $owner->isGuest()) {
            return Cart::query()->where('customer_id', $owner->customerId)->whereNull('converted_order_id');
        }
        if ($owner->guestToken === null) {
            return null;
        }

        return Cart::query()
            ->whereNull('customer_id')
            ->whereNull('converted_order_id')
            ->where('token_hash', CartOwner::hashToken($owner->guestToken))
            ->where('expires_at', '>', now());
    }

    /**
     * @return array{0: Cart, 1: ?string}
     */
    private function lockOrCreate(CartOwner $owner): array
    {
        $cart = $this->query($owner)?->lockForUpdate()->first();
        if ($cart !== null) {
            return [$cart, null];
        }

        if (! $owner->isGuest()) {
            return [Cart::query()->create(['customer_id' => $owner->customerId]), null];
        }

        $token = CartOwner::newToken();

        return [Cart::query()->create([
            'token_hash' => CartOwner::hashToken($token),
            'expires_at' => now()->addDays(CartRules::GUEST_TTL_DAYS),
        ]), $token];
    }

    private function lockExisting(CartOwner $owner): Cart
    {
        $cart = $this->query($owner)?->lockForUpdate()->first();
        if ($cart === null) {
            throw (new ModelNotFoundException)->setModel(CartItem::class);
        }

        return $cart;
    }

    private function touch(Cart $cart): void
    {
        $cart->forceFill(['expires_at' => $cart->customer_id === null ? now()->addDays(CartRules::GUEST_TTL_DAYS) : null])->save();
        $cart->touch();
    }
}
