<?php

namespace App\Modules\Purchasing\Domain;

use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use InvalidArgumentException;

/**
 * Server-side totals of a purchase document. Unit costs are tax-exclusive (as on supplier
 * invoices); each line is rounded once: subtotal = qty × cost × (100 − discount %) ÷ 100
 * (ST2a: line discount, default 0), tax = subtotal × rate %. Document totals are sums of
 * the rounded lines, so they always match the printed lines.
 *
 * SC4b: a line may carry `bill_discount_amount` (its share of a whole-bill discount, see
 * billDiscountShares()); it is taken off the line subtotal before tax, so VAT is on the value
 * actually charged.
 */
final class PurchaseTotals
{
    /**
     * @param  list<array{quantity: string, unit_cost: string, tax_rate: string, discount_percent?: ?string, bill_discount_amount?: ?string}>  $lines
     * @return array{lines: list<array{line_subtotal: string, line_tax: string, line_total: string}>, subtotal: string, tax_total: string, total: string}
     */
    public static function calculate(array $lines, string $currency): array
    {
        $subtotal = Money::zero($currency);
        $tax = Money::zero($currency);
        $computed = [];

        foreach ($lines as $line) {
            // The discounted unit cost is exact (cost 4 dp × percentage 4 dp ÷ 100), so the line is rounded once.
            $discount = (string) ($line['discount_percent'] ?? '0');
            $unitCost = Decimal::isZero($discount)
                ? (string) $line['unit_cost']
                : Decimal::div(Decimal::mul((string) $line['unit_cost'], Decimal::sub('100', $discount, 4), 10), '100', 12);
            $lineSubtotal = Money::ofProduct((string) $line['quantity'], $unitCost, $currency)
                ->minus(Money::of((string) ($line['bill_discount_amount'] ?? '0'), $currency));
            $lineTax = $lineSubtotal->percent($line['tax_rate']);
            $computed[] = [
                'line_subtotal' => $lineSubtotal->amount(),
                'line_tax' => $lineTax->amount(),
                'line_total' => $lineSubtotal->plus($lineTax)->amount(),
            ];
            $subtotal = $subtotal->plus($lineSubtotal);
            $tax = $tax->plus($lineTax);
        }

        return [
            'lines' => $computed,
            'subtotal' => $subtotal->amount(),
            'tax_total' => $tax->amount(),
            'total' => $subtotal->plus($tax)->amount(),
        ];
    }

    /**
     * SC4b: a whole-bill discount spread over the lines pro rata by their net values (after
     * the line discount, excluding VAT), each share rounded to 2 decimals; the rounding
     * remainder goes to the largest line (the first one on a tie), so the shares add up to
     * the discount exactly. The discount must not exceed the lines' total.
     *
     * @param  list<string>  $nets  line subtotals before the bill discount
     * @return list<string>
     */
    public static function billDiscountShares(array $nets, string $discount, string $currency): array
    {
        $discount = Money::of($discount, $currency);
        $total = array_reduce($nets, fn (Money $sum, string $net) => $sum->plus(Money::of($net, $currency)), Money::zero($currency));
        if ($discount->greaterThan($total)) {
            throw new InvalidArgumentException('The bill discount exceeds the lines\' total.');
        }
        if ($discount->isZero()) {
            return array_map(fn () => Money::zero($currency)->amount(), $nets);
        }

        $shares = [];
        $allocated = Money::zero($currency);
        $largest = 0;
        foreach ($nets as $i => $net) {
            $share = Money::of(Decimal::div(Decimal::mul($discount->amount(), $net, 12), $total->amount(), 2), $currency);
            $shares[$i] = $share;
            $allocated = $allocated->plus($share);
            if (Decimal::compare($net, $nets[$largest]) > 0) {
                $largest = $i;
            }
        }
        $shares[$largest] = $shares[$largest]->plus($discount->minus($allocated));

        return array_map(fn (Money $m) => $m->amount(), $shares);
    }

    /**
     * SC4b: the discount a bill discount of `type` / `value` gives on lines worth `$net` in
     * total: the amount itself, or value % of the net (2 decimals).
     */
    public static function billDiscountTotal(string $type, string $value, string $net, string $currency): string
    {
        return Money::of($type === 'percent' ? Decimal::div(Decimal::mul($net, $value, 8), '100', 2) : Decimal::round($value, 2), $currency)->amount();
    }
}
