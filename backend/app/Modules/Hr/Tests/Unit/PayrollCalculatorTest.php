<?php

namespace App\Modules\Hr\Tests\Unit;

use App\Modules\Hr\Domain\AmountInWords;
use App\Modules\Hr\Domain\PayrollCalculator;
use PHPUnit\Framework\TestCase;

/**
 * HR2 §3 golden values on a 30-day month (gross 17,000 = basic 10,000 + house rent 5,000 +
 * medical 1,000 + conveyance 1,000; monthly TDS 500).
 */
class PayrollCalculatorTest extends TestCase
{
    private const STRUCTURE = ['basic' => '10000.00', 'gross' => '17000.00', 'tds_monthly' => '500.00', 'pf_enabled' => true];

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function settings(array $overrides = []): array
    {
        return $overrides + [
            'absence_basis' => 'gross', 'half_day_counts' => '0.50', 'late_days_per_absence' => 3, 'unmarked_as' => 'present',
            'overtime_multiplier' => '2.00', 'overtime_hours_basis' => 208, 'pf_employee_percent' => '10.00', 'pf_employer_percent' => '10.00',
            'round_net_to' => '1', 'festival_bonus_percent' => '100.00', 'festival_bonus_min_service_months' => 12, 'festival_bonus_prorate' => false,
        ];
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array{days_in_month: int, employment_days: int, absent: int, late: int, half_day: int, leave_unpaid: string, unmarked: int, overtime_hours: string}
     */
    private function month(array $overrides = []): array
    {
        return $overrides + ['days_in_month' => 30, 'employment_days' => 30, 'absent' => 2, 'late' => 7, 'half_day' => 2, 'leave_unpaid' => '1.5', 'unmarked' => 3, 'overtime_hours' => '10.00'];
    }

    private const MANUAL = ['additions' => '0', 'other_deductions' => '0', 'tds' => null, 'advance_recovery' => null];

    public function test_a_full_month_with_absence_half_days_lates_overtime_tds_pf_advance_and_rounding(): void
    {
        $line = PayrollCalculator::salary(self::STRUCTURE, $this->month(), $this->settings(), self::MANUAL, '2000');

        // Unpaid: 2 absent + 1.5 unpaid leave + 2 × 0.5 half days + ⌊7 ÷ 3⌋ = 2 lates; unmarked count as present.
        $this->assertSame('6.50', $line['unpaid_days']);
        $this->assertSame(2, $line['unpaid_breakdown']['lates_converted']);
        $this->assertSame(0, $line['unpaid_breakdown']['unmarked_as_absent']);
        $this->assertSame('17000.00', $line['prorated_gross']);
        $this->assertSame('3683.33', $line['absence_deduction']);   // 566.6667 × 6.5
        $this->assertSame('961.54', $line['overtime_pay']);         // 10 h × 48.0769 × 2
        $this->assertSame('500.00', $line['tds']);
        $this->assertSame('1000.00', $line['pf_employee']);
        $this->assertSame('1000.00', $line['pf_employer']);
        $this->assertSame('2000.00', $line['advance_recovery']);
        $this->assertSame('14278.21', $line['gross_earned']);
        $this->assertSame('3500.00', $line['total_deductions']);
        $this->assertSame('-0.21', $line['rounding']);
        $this->assertSame('10778.00', $line['net_pay']);
        $this->assertSame([['code' => 'unmarked_days', 'blocking' => false, 'days' => 3, 'counted_as' => 'present']], $line['warnings']);

        // The books balance: Dr salaries (gross earned + employer PF − other + rounding) = net + TDS + PF both sides + recovery.
        $debit = bcadd(bcadd($line['gross_earned'], $line['pf_employer'], 2), $line['rounding'], 2);
        $credit = bcadd(bcadd(bcadd($line['net_pay'], $line['tds'], 2), bcadd($line['pf_employee'], $line['pf_employer'], 2), 2), $line['advance_recovery'], 2);
        $this->assertSame($debit, $credit);
    }

    public function test_absence_on_basic_unmarked_as_absent_and_lates_off(): void
    {
        $basic = PayrollCalculator::salary(self::STRUCTURE, $this->month(), $this->settings(['absence_basis' => 'basic']), self::MANUAL, '0');
        $this->assertSame('2166.67', $basic['absence_deduction']); // 333.3333 × 6.5

        $absent = PayrollCalculator::salary(self::STRUCTURE, $this->month(), $this->settings(['unmarked_as' => 'absent', 'late_days_per_absence' => 0]), self::MANUAL, '0');
        $this->assertSame('7.50', $absent['unpaid_days']);           // 2 + 1.5 + 1 + 0 lates + 3 unmarked
        $this->assertSame(3, $absent['unpaid_breakdown']['unmarked_as_absent']);
        $this->assertSame('absent', $absent['warnings'][0]['counted_as']);

        $halfDay = PayrollCalculator::salary(self::STRUCTURE, $this->month(['absent' => 0, 'late' => 0, 'leave_unpaid' => '0', 'unmarked' => 0, 'half_day' => 3]), $this->settings(['half_day_counts' => '1.00']), self::MANUAL, '0');
        $this->assertSame('3.00', $halfDay['unpaid_days']);
        $this->assertSame('1700.00', $halfDay['absence_deduction']);
    }

    public function test_joining_or_leaving_mid_month_prorates_gross_tds_and_pf(): void
    {
        $line = PayrollCalculator::salary(self::STRUCTURE, $this->month(['employment_days' => 20, 'absent' => 0, 'late' => 0, 'half_day' => 0, 'leave_unpaid' => '0', 'unmarked' => 0, 'overtime_hours' => '0']), $this->settings(), self::MANUAL, '0');

        $this->assertSame('11333.33', $line['prorated_gross']);
        $this->assertSame('333.33', $line['tds']);
        $this->assertSame('666.67', $line['pf_employee']);
        $this->assertSame('666.67', $line['pf_employer']);
        $this->assertSame('10333.33', bcadd($line['net_pay'], bcsub('0', $line['rounding'], 2), 2));
        $this->assertSame('10333.00', $line['net_pay']);
    }

    public function test_the_advance_recovery_is_capped_and_net_never_goes_negative(): void
    {
        $capped = PayrollCalculator::salary(self::STRUCTURE, $this->month(['unmarked' => 0]), $this->settings(['round_net_to' => '0.01']), self::MANUAL, '50000');
        $this->assertSame('0.00', $capped['net_pay']);
        $this->assertSame('0.00', $capped['rounding']);
        $this->assertSame('12778.21', $capped['advance_recovery']);
        $this->assertSame([['code' => 'advance_capped', 'blocking' => false, 'due' => '50000.00', 'recovered' => '12778.21']], $capped['warnings']);

        // A whole month absent: the deduction stops at the gross, TDS and PF are cut to nothing.
        $absent = PayrollCalculator::salary(self::STRUCTURE, $this->month(['absent' => 30, 'late' => 0, 'half_day' => 0, 'leave_unpaid' => '0', 'unmarked' => 0, 'overtime_hours' => '0']), $this->settings(), self::MANUAL, '1000');
        $this->assertSame('17000.00', $absent['absence_deduction']);
        $this->assertSame('0.00', $absent['gross_earned']);
        $this->assertSame(['0.00', '0.00', '0.00', '0.00'], [$absent['tds'], $absent['pf_employee'], $absent['advance_recovery'], $absent['net_pay']]);
        $this->assertSame(['net_capped', 'net_capped', 'advance_capped'], array_column($absent['warnings'], 'code'));
    }

    public function test_manual_figures_replace_the_automatic_ones(): void
    {
        $line = PayrollCalculator::salary(self::STRUCTURE, $this->month(['unmarked' => 0]), $this->settings(['round_net_to' => '0.01']),
            ['additions' => '721.79', 'other_deductions' => '300', 'tds' => '0', 'advance_recovery' => '500'], '2000');

        $this->assertSame('15000.00', $line['gross_earned']);
        $this->assertSame(['0.00', '300.00', '500.00'], [$line['tds'], $line['other_deductions'], $line['advance_recovery']]);
        $this->assertSame('13200.00', $line['net_pay']);
    }

    public function test_the_festival_bonus_and_its_eligibility(): void
    {
        $this->assertSame('10000.00', PayrollCalculator::festivalBonus('10000', '100', 12, 12, false));
        $this->assertSame('5000.00', PayrollCalculator::festivalBonus('10000', '50', 30, 12, false));
        $this->assertNull(PayrollCalculator::festivalBonus('10000', '100', 7, 12, false));
        $this->assertSame('5833.33', PayrollCalculator::festivalBonus('10000', '100', 7, 12, true));
        $this->assertNull(PayrollCalculator::festivalBonus('10000', '100', 0, 12, true));
        $this->assertSame('10000.00', PayrollCalculator::festivalBonus('10000', '100', 0, 0, false));

        $line = PayrollCalculator::bonus('5833.33', $this->settings(), ['additions' => '0', 'other_deductions' => '0', 'tds' => null]);
        $this->assertSame(['5833.33', '0.00', '0.00', '0.00', '0.00'], [$line['gross_earned'], $line['tds'], $line['pf_employee'], $line['pf_employer'], $line['advance_recovery']]);
        $this->assertSame(['5833.00', '-0.33'], [$line['net_pay'], $line['rounding']]);
    }

    public function test_amounts_in_words(): void
    {
        $this->assertSame('Taka thirteen thousand one hundred ninety-five only', AmountInWords::taka('13195.00'));
        $this->assertSame('Taka one crore twenty-three lakh forty-five thousand six hundred seventy-eight and fifty poisha only', AmountInWords::taka('12345678.50'));
        $this->assertSame('Taka zero only', AmountInWords::taka('0.00'));
        $this->assertSame('Taka one hundred twenty crore only', AmountInWords::taka('1200000000'));
    }
}
