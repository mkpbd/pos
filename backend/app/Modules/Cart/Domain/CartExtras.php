<?php

namespace App\Modules\Cart\Domain;

use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;

/**
 * What the cart tells the shopper next to its totals (nothing here changes a price): how much
 * the cart saves and how far it is from free delivery. Pure, exact decimals.
 */
final class CartExtras
{
    /**
     * The saving against the crossed-out prices plus the promotion and coupon discounts.
     *
     * @param  list<array{quantity: string, unit_price: string, compare_at_price: ?string, ...}>  $lines  the counted lines
     */
    public static function savings(array $lines, string $discountTotal, string $currency): string
    {
        $saved = Money::of($discountTotal, $currency);
        foreach ($lines as $line) {
            $compareAt = $line['compare_at_price'];
            if ($compareAt !== null && Decimal::compare($compareAt, $line['unit_price']) > 0) {
                $saved = $saved->plus(Money::ofProduct($line['quantity'], Decimal::sub($compareAt, $line['unit_price'], 2), $currency));
            }
        }

        return $saved->amount();
    }

    /**
     * The nearest free-delivery threshold, compared with the goods total as the checkout does.
     * `zones` names the delivery zones it holds for ([] = every zone); null when no zone has one
     * threshold for all its methods.
     *
     * @param  list<array{zone: string, free_over: ?string}>  $zones
     * @return array{zones: list<string>, free_over: string, remaining: string, percent: int}|null
     */
    public static function freeDelivery(array $zones, string $goods): ?array
    {
        $offers = array_values(array_filter($zones, fn (array $z) => $z['free_over'] !== null && Decimal::compare($z['free_over'], '0') > 0));
        if ($offers === []) {
            return null;
        }
        $threshold = array_reduce($offers, fn (string $min, array $z) => Decimal::min($min, $z['free_over']), $offers[0]['free_over']);
        $names = array_column(array_filter($offers, fn (array $z) => Decimal::compare($z['free_over'], $threshold) === 0), 'zone');
        $reached = Decimal::compare($goods, $threshold) >= 0;

        return [
            'zones' => count($names) === count($zones) ? [] : $names,
            'free_over' => Decimal::round($threshold, 2),
            'remaining' => $reached ? '0.00' : Decimal::sub($threshold, $goods, 2),
            'percent' => $reached ? 100 : (int) Decimal::floor(Decimal::div(Decimal::mul($goods, '100', 4), $threshold, 4)),
        ];
    }
}
