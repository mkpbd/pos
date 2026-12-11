<?php

namespace App\Modules\Sales\Domain;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\MobileWallet;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;

/**
 * Critical workflow #7: multiple payments. Applies the tendered payments to a sale total:
 * split payments add up, anything short of the total remains due, and only cash can be
 * over-tendered (the excess is change, taken from the last cash payments first). TM1: a shop
 * may round the cash part of the total to the nearest 0.50 / 1.00 (`$roundTo`); the difference is
 * the sale's `rounding`, and the payable amount is total + rounding.
 */
final class PaymentSettlement
{
    /** TM1: the increments a shop may round cash totals to. */
    public const ROUNDINGS = ['0.50', '1.00'];

    /**
     * @param  list<array{method: PaymentMethod, amount: string, reference?: ?string, wallet?: ?MobileWallet}>  $tenders
     * @return array{
     *   payments: list<array{method: PaymentMethod, amount: string, tendered: ?string, reference: ?string, wallet: ?MobileWallet}>,
     *   paid_total: string, change: string, due: string, rounding: string, payable: string
     * }
     *
     * @throws BusinessRuleViolation NON_CASH_OVERPAYMENT
     */
    public static function settle(Money $total, array $tenders, ?string $roundTo = null): array
    {
        $currency = $total->currency;
        $tendered = array_reduce($tenders, fn (Money $sum, array $t) => $sum->plus(Money::of($t['amount'], $currency)), Money::zero($currency));
        $cash = array_reduce(
            array_filter($tenders, fn (array $t) => $t['method'] === PaymentMethod::Cash),
            fn (Money $sum, array $t) => $sum->plus(Money::of($t['amount'], $currency)),
            Money::zero($currency),
        );
        $rounding = self::rounding($total, $tendered->minus($cash), $cash, $roundTo);
        $payable = $total->plus($rounding);
        $change = $tendered->greaterThan($payable) ? $tendered->minus($payable) : Money::zero($currency);

        if ($change->greaterThan($cash)) {
            throw new BusinessRuleViolation('NON_CASH_OVERPAYMENT', 'Card and mobile payments must not exceed the amount due; only cash can be over-tendered.', [
                'total' => $payable->amount(),
                'tendered' => $tendered->amount(),
            ]);
        }

        $applied = array_map(fn (array $t) => Money::of($t['amount'], $currency), $tenders);
        $remainingChange = $change;
        for ($i = count($tenders) - 1; $i >= 0 && $remainingChange->isPositive(); $i--) {
            if ($tenders[$i]['method'] !== PaymentMethod::Cash) {
                continue;
            }
            $take = $remainingChange->greaterThan($applied[$i]) ? $applied[$i] : $remainingChange;
            $applied[$i] = $applied[$i]->minus($take);
            $remainingChange = $remainingChange->minus($take);
        }

        $payments = [];
        foreach ($tenders as $i => $t) {
            if ($applied[$i]->isZero()) {
                continue; // a cash tender that only produced change
            }
            $payments[] = [
                'method' => $t['method'],
                'amount' => $applied[$i]->amount(),
                'tendered' => $t['method'] === PaymentMethod::Cash ? Money::of($t['amount'], $currency)->amount() : null,
                'reference' => $t['reference'] ?? null,
                'wallet' => $t['wallet'] ?? null,
            ];
        }

        $paid = $tendered->minus($change);

        return [
            'payments' => $payments,
            'paid_total' => $paid->amount(),
            'change' => $change->amount(),
            'due' => $payable->minus($paid)->amount(),
            'rounding' => $rounding->amount(),
            'payable' => $payable->amount(),
        ];
    }

    /**
     * TM1: what the cash part of the total is rounded by — the amount left after the other tenders,
     * taken to the nearest $roundTo (half up) — when that part is paid in cash in full. Nothing when
     * the shop does not round, no cash is tendered, or the sale is left (partly) due.
     */
    private static function rounding(Money $total, Money $nonCash, Money $cash, ?string $roundTo): Money
    {
        $zero = Money::zero($total->currency);
        if ($roundTo === null || ! in_array($roundTo, self::ROUNDINGS, true) || ! $cash->isPositive()) {
            return $zero;
        }
        $cashDue = $total->minus($nonCash);
        if (! $cashDue->isPositive()) {
            return $zero;
        }
        $steps = Decimal::round(Decimal::div($cashDue->amount(), $roundTo, 6), 0);
        $rounded = Money::of(Decimal::mul($steps, $roundTo, 2), $total->currency);

        return $cash->lessThan($rounded) ? $zero : $rounded->minus($cashDue);
    }
}
