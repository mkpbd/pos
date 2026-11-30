<?php

namespace App\Modules\Purchasing\Tests\Unit;

use App\Modules\Purchasing\Domain\PurchaseTotals;
use PHPUnit\Framework\TestCase;

class PurchaseTotalsTest extends TestCase
{
    public function test_lines_are_rounded_once_and_document_totals_are_their_sums(): void
    {
        $totals = PurchaseTotals::calculate([
            ['quantity' => '10', 'unit_cost' => '18.50', 'tax_rate' => '15'],
            ['quantity' => '1.250', 'unit_cost' => '33.3333', 'tax_rate' => '7.5'], // 41.666625 → 41.67; tax 3.125… → 3.13
            ['quantity' => '3', 'unit_cost' => '0.335', 'tax_rate' => '0'],        // 1.005 → 1.01
        ], 'BDT');

        $this->assertSame(['line_subtotal' => '185.00', 'line_tax' => '27.75', 'line_total' => '212.75'], $totals['lines'][0]);
        $this->assertSame(['line_subtotal' => '41.67', 'line_tax' => '3.13', 'line_total' => '44.80'], $totals['lines'][1]);
        $this->assertSame('1.01', $totals['lines'][2]['line_total']);
        $this->assertSame('227.68', $totals['subtotal']);
        $this->assertSame('30.88', $totals['tax_total']);
        $this->assertSame('258.56', $totals['total']);
    }

    public function test_line_discount_is_applied_before_tax_with_one_rounding(): void
    {
        $totals = PurchaseTotals::calculate([
            ['quantity' => '10', 'unit_cost' => '18.50', 'tax_rate' => '15', 'discount_percent' => '5'],   // 175.75; tax 26.3625 → 26.36
            ['quantity' => '1', 'unit_cost' => '0.005', 'tax_rate' => '0', 'discount_percent' => '10'],     // 0.0045 → 0.00 (not 0.01 × 0.9)
            ['quantity' => '2', 'unit_cost' => '10', 'tax_rate' => '0', 'discount_percent' => null],        // no discount
        ], 'BDT');

        $this->assertSame(['line_subtotal' => '175.75', 'line_tax' => '26.36', 'line_total' => '202.11'], $totals['lines'][0]);
        $this->assertSame('0.00', $totals['lines'][1]['line_subtotal']);
        $this->assertSame('20.00', $totals['lines'][2]['line_subtotal']);
        $this->assertSame('195.75', $totals['subtotal']);
        $this->assertSame('222.11', $totals['total']);
    }

    public function test_empty_document(): void
    {
        $this->assertSame('0.00', PurchaseTotals::calculate([], 'BDT')['total']);
    }

    public function test_bill_discount_shares_are_pro_rata_and_the_remainder_goes_to_the_largest_line(): void
    {
        // 10.00 over 100 / 250 / 100: 2.22 + 5.56 + 2.22 = 10.00 (no remainder).
        $this->assertSame(['2.22', '5.56', '2.22'], PurchaseTotals::billDiscountShares(['100.00', '250.00', '100.00'], '10.00', 'BDT'));
        // 10.00 over three equal lines: 3.33 × 3 = 9.99; the cent goes to the first largest line.
        $this->assertSame(['3.34', '3.33', '3.33'], PurchaseTotals::billDiscountShares(['50.00', '50.00', '50.00'], '10.00', 'BDT'));
        // 0.05 over 10 / 30: 0.0125 → 0.01, 0.0375 → 0.04 = 0.05.
        $this->assertSame(['0.01', '0.04'], PurchaseTotals::billDiscountShares(['10.00', '30.00'], '0.05', 'BDT'));
        // The whole bill: every line goes to zero.
        $this->assertSame(['10.00', '30.00'], PurchaseTotals::billDiscountShares(['10.00', '30.00'], '40.00', 'BDT'));
        $this->assertSame(['0.00', '0.00'], PurchaseTotals::billDiscountShares(['10.00', '30.00'], '0', 'BDT'));
    }

    public function test_bill_discount_shares_never_exceed_the_lines(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        PurchaseTotals::billDiscountShares(['10.00', '30.00'], '40.01', 'BDT');
    }

    public function test_bill_discount_total_and_the_line_share_comes_off_before_tax(): void
    {
        $this->assertSame('26.00', PurchaseTotals::billDiscountTotal('percent', '10', '260.00', 'BDT'));
        $this->assertSame('3.70', PurchaseTotals::billDiscountTotal('percent', '1.4231', '260.00', 'BDT')); // 3.70006
        $this->assertSame('15.50', PurchaseTotals::billDiscountTotal('amount', '15.5', '260.00', 'BDT'));

        $totals = PurchaseTotals::calculate([
            ['quantity' => '10', 'unit_cost' => '20', 'tax_rate' => '15', 'bill_discount_amount' => '20.00'],
            ['quantity' => '5', 'unit_cost' => '12', 'tax_rate' => '0', 'bill_discount_amount' => '6.00'],
        ], 'BDT');
        $this->assertSame(['line_subtotal' => '180.00', 'line_tax' => '27.00', 'line_total' => '207.00'], $totals['lines'][0]);
        $this->assertSame(['234.00', '27.00', '261.00'], [$totals['subtotal'], $totals['tax_total'], $totals['total']]);
    }
}
