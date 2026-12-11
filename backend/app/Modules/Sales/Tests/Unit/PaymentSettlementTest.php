<?php

namespace App\Modules\Sales\Tests\Unit;

use App\Modules\Sales\Domain\PaymentMethod;
use App\Modules\Sales\Domain\PaymentSettlement;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Money;
use PHPUnit\Framework\TestCase;

/**
 * Critical workflow #7: multiple payment processing.
 */
class PaymentSettlementTest extends TestCase
{
    private function settle(string $total, array $tenders): array
    {
        return PaymentSettlement::settle(Money::of($total, 'BDT'), array_map(fn (array $t) => ['method' => $t[0], 'amount' => $t[1]], $tenders));
    }

    public function test_cash_totals_round_to_the_shop_increment_only_when_paid_in_cash(): void
    {
        // 99.99 in cash: rounded up to 100 (the customer pays 0.01 more); 100 tendered is exact.
        $up = PaymentSettlement::settle(Money::of('99.99', 'BDT'), [['method' => PaymentMethod::Cash, 'amount' => '100']], '1.00');
        $this->assertSame(['0.01', '100.00', '100.00', '0.00', '0.00'], [$up['rounding'], $up['payable'], $up['paid_total'], $up['change'], $up['due']]);
        $this->assertSame('100.00', $up['payments'][0]['amount']);

        // 99.40 in cash: rounded down to 99 (0.40 given away); 100 tendered gives 1.00 change.
        $down = PaymentSettlement::settle(Money::of('99.40', 'BDT'), [['method' => PaymentMethod::Cash, 'amount' => '100']], '1.00');
        $this->assertSame(['-0.40', '99.00', '99.00', '1.00', '0.00'], [$down['rounding'], $down['payable'], $down['paid_total'], $down['change'], $down['due']]);

        // Half rounds up; 0.50 increments round to the half.
        $this->assertSame('0.50', PaymentSettlement::settle(Money::of('99.50', 'BDT'), [['method' => PaymentMethod::Cash, 'amount' => '100']], '1.00')['rounding']);
        $this->assertSame('0.20', PaymentSettlement::settle(Money::of('99.30', 'BDT'), [['method' => PaymentMethod::Cash, 'amount' => '100']], '0.50')['rounding']);

        // Only the cash part is rounded: 50 by card leaves 49.99 in cash → 50.
        $split = PaymentSettlement::settle(Money::of('99.99', 'BDT'), [['method' => PaymentMethod::Card, 'amount' => '50'], ['method' => PaymentMethod::Cash, 'amount' => '50']], '1.00');
        $this->assertSame(['0.01', '100.00', '0.00'], [$split['rounding'], $split['paid_total'], $split['change']]);

        // No cash, cash short of the rounded amount (left due), or no shop rounding: nothing is rounded.
        $this->assertSame('0.00', PaymentSettlement::settle(Money::of('99.99', 'BDT'), [['method' => PaymentMethod::Card, 'amount' => '99.99']], '1.00')['rounding']);
        $partial = PaymentSettlement::settle(Money::of('99.99', 'BDT'), [['method' => PaymentMethod::Cash, 'amount' => '20']], '1.00');
        $this->assertSame(['0.00', '79.99'], [$partial['rounding'], $partial['due']]);
        $this->assertSame('0.00', PaymentSettlement::settle(Money::of('99.99', 'BDT'), [['method' => PaymentMethod::Cash, 'amount' => '100']])['rounding']);
        $this->assertSame('0.00', PaymentSettlement::settle(Money::of('99.99', 'BDT'), [['method' => PaymentMethod::Cash, 'amount' => '100']], '5.00')['rounding']);
    }

    public function test_cash_over_the_total_gives_change(): void
    {
        $result = $this->settle('230.00', [[PaymentMethod::Cash, '250']]);

        $this->assertSame('230.00', $result['paid_total']);
        $this->assertSame('20.00', $result['change']);
        $this->assertSame('0.00', $result['due']);
        $this->assertSame('230.00', $result['payments'][0]['amount']);
        $this->assertSame('250.00', $result['payments'][0]['tendered']);
    }

    public function test_split_payment_takes_change_from_cash_only(): void
    {
        $result = $this->settle('230.00', [[PaymentMethod::Card, '100'], [PaymentMethod::Cash, '150']]);

        $this->assertSame([['card', '100.00', null], ['cash', '130.00', '150.00']], array_map(
            fn (array $p) => [$p['method']->value, $p['amount'], $p['tendered']],
            $result['payments'],
        ));
        $this->assertSame('20.00', $result['change']);
    }

    public function test_partial_payment_leaves_the_rest_due(): void
    {
        $result = $this->settle('230.00', [[PaymentMethod::MobileBanking, '100.50']]);

        $this->assertSame('100.50', $result['paid_total']);
        $this->assertSame('129.50', $result['due']);
        $this->assertSame('0.00', $result['change']);
    }

    public function test_no_payment_is_a_full_credit_sale(): void
    {
        $result = $this->settle('99.99', []);

        $this->assertSame([], $result['payments']);
        $this->assertSame('99.99', $result['due']);
    }

    public function test_card_cannot_be_overpaid(): void
    {
        $this->expectException(BusinessRuleViolation::class);
        $this->expectExceptionMessage('only cash can be over-tendered');

        $this->settle('230.00', [[PaymentMethod::Card, '240'], [PaymentMethod::Cash, '5']]);
    }
}
