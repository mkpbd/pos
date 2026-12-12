<?php

namespace App\Modules\Hr\Domain;

use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * HR2: the figures of one payroll line (pure; amounts are NUMERIC strings, 2 decimals; daily and
 * hourly rates are worked out with 4 decimals and each amount is rounded once).
 *
 * Salary line:
 *  - prorated gross = gross × employment days ÷ days in month;
 *  - unpaid days = absent + unpaid leave + half days × half_day_counts
 *    + ⌊lates ÷ late_days_per_absence⌋ (when set) + unmarked days (when unmarked_as = absent);
 *  - absence deduction = (gross or basic ÷ days in month) × unpaid days, at most the prorated gross;
 *  - overtime pay = approved overtime hours × basic ÷ overtime_hours_basis × multiplier;
 *  - TDS = the monthly TDS prorated like the gross; PF = prorated basic × percent (both sides);
 *  - advance recovery = the due installments.
 * Bonus line: the bonus only (TDS 0 unless edited; no attendance deductions, PF or recovery).
 *
 * gross earned = prorated gross − absence deduction + overtime + bonus + commission (HR3c) + additions. Deductions are
 * taken in the order TDS, PF, other deductions, advance recovery, each at most what is left, so the
 * net is never negative (warnings `net_capped` / `advance_capped`). net = gross earned − deductions,
 * rounded per round_net_to (the difference is `rounding`, booked to the salaries expense).
 */
final class PayrollCalculator
{
    /**
     * @param  array{basic: string, gross: string, tds_monthly: string, pf_enabled: bool}  $structure
     * @param  array{days_in_month: int, employment_days: int, absent: int, late: int, half_day: int, leave_unpaid: string, unmarked: int, overtime_hours: string}  $attendance
     * @param  array<string, mixed>  $settings  HrSettings::get()
     * @param  array{additions: string, other_deductions: string, tds: ?string, advance_recovery: ?string}  $manual  NULL tds / advance_recovery = automatic
     * @param  string  $advanceDue  the employee's due installments this period
     * @param  ?array{net: string, percent: string, commission: string}  $commission  HR3c: the month's sales commission (SalesCommission row: net sales, percent, amount), null = none
     * @return array<string, mixed>
     */
    public static function salary(array $structure, array $attendance, array $settings, array $manual, string $advanceDue, ?array $commission = null): array
    {
        $days = (string) $attendance['days_in_month'];
        $employed = (string) $attendance['employment_days'];
        $prorate = fn (string $amount) => Decimal::div(Decimal::mul($amount, $employed, 4), $days, 2);

        $prorated = $prorate($structure['gross']);
        $latesConverted = $settings['late_days_per_absence'] > 0 ? intdiv($attendance['late'], $settings['late_days_per_absence']) : 0;
        $unmarkedAbsent = $settings['unmarked_as'] === 'absent' ? $attendance['unmarked'] : 0;
        $halfDays = Decimal::mul((string) $attendance['half_day'], $settings['half_day_counts'], 2);
        $unpaid = Decimal::add(Decimal::add((string) ($attendance['absent'] + $latesConverted + $unmarkedAbsent), $attendance['leave_unpaid'], 2), $halfDays, 2);

        $basis = $settings['absence_basis'] === 'basic' ? $structure['basic'] : $structure['gross'];
        $daily = Decimal::div($basis, $days, 4);
        $absence = Decimal::min(Decimal::mul($daily, $unpaid, 2), $prorated);

        $hourly = Decimal::div($structure['basic'], (string) $settings['overtime_hours_basis'], 4);
        $overtime = Decimal::mul(Decimal::mul($hourly, $attendance['overtime_hours'], 4), $settings['overtime_multiplier'], 2);

        $pfBasic = $structure['pf_enabled'] ? $prorate($structure['basic']) : '0';
        $warnings = [];
        if ($attendance['unmarked'] > 0) {
            $warnings[] = ['code' => 'unmarked_days', 'blocking' => false, 'days' => $attendance['unmarked'], 'counted_as' => $settings['unmarked_as']];
        }

        $figures = [
            'unpaid_days' => $unpaid,
            'unpaid_breakdown' => [
                'absent' => $attendance['absent'],
                'unpaid_leave' => Decimal::round($attendance['leave_unpaid'], 1),
                'half_days' => $attendance['half_day'],
                'half_day_counts' => $halfDays,
                'late_days' => $attendance['late'],
                'lates_converted' => $latesConverted,
                'unmarked' => $attendance['unmarked'],
                'unmarked_as_absent' => $unmarkedAbsent,
            ],
            'overtime_hours' => Decimal::round($attendance['overtime_hours'], 2),
            'prorated_gross' => $prorated,
            'absence_deduction' => $absence,
            'overtime_pay' => $overtime,
            'bonus' => '0.00',
            'commission_sales' => $commission === null ? '0.00' : Decimal::round($commission['net'], 2),
            'commission_percent' => $commission === null ? null : Decimal::round($commission['percent'], 2),
            'commission' => $commission === null ? '0.00' : Decimal::round($commission['commission'], 2),
            'additions' => Decimal::round($manual['additions'], 2),
            'pf_employer' => Decimal::div(Decimal::mul($pfBasic, $settings['pf_employer_percent'], 4), '100', 2),
        ];
        $deductions = [
            'tds' => $manual['tds'] ?? $prorate($structure['tds_monthly']),
            'pf_employee' => Decimal::div(Decimal::mul($pfBasic, $settings['pf_employee_percent'], 4), '100', 2),
            'other_deductions' => $manual['other_deductions'],
            'advance_recovery' => $manual['advance_recovery'] ?? $advanceDue,
        ];

        return self::totals($figures, $deductions, $settings, $warnings);
    }

    /**
     * @param  array{additions: string, other_deductions: string, tds: ?string}  $manual
     * @return array<string, mixed>
     */
    public static function bonus(string $bonus, array $settings, array $manual): array
    {
        $figures = [
            'unpaid_days' => '0.00',
            'unpaid_breakdown' => [],
            'overtime_hours' => '0.00',
            'prorated_gross' => '0.00',
            'absence_deduction' => '0.00',
            'overtime_pay' => '0.00',
            'bonus' => Decimal::round($bonus, 2),
            'commission_sales' => '0.00',
            'commission_percent' => null,
            'commission' => '0.00',
            'additions' => Decimal::round($manual['additions'], 2),
            'pf_employer' => '0.00',
        ];
        $deductions = ['tds' => $manual['tds'] ?? '0', 'pf_employee' => '0', 'other_deductions' => $manual['other_deductions'], 'advance_recovery' => '0'];

        return self::totals($figures, $deductions, $settings, []);
    }

    /**
     * The festival bonus of an employee with $months of service (null = not eligible):
     * basic × percent ÷ 100 from the minimum service on; below it pro-rata (× months ÷ minimum)
     * when the setting allows.
     */
    public static function festivalBonus(string $basic, string $percent, int $months, int $minMonths, bool $prorate): ?string
    {
        $full = Decimal::div(Decimal::mul($basic, $percent, 4), '100', 4);
        if ($minMonths === 0 || $months >= $minMonths) {
            return Decimal::round($full, 2);
        }
        if (! $prorate || $months < 1) {
            return null;
        }

        return Decimal::div(Decimal::mul($full, (string) $months, 4), (string) $minMonths, 2);
    }

    /**
     * @param  array<string, mixed>  $figures
     * @param  array{tds: string, pf_employee: string, other_deductions: string, advance_recovery: string}  $deductions
     * @param  list<array<string, mixed>>  $warnings
     * @return array<string, mixed>
     */
    private static function totals(array $figures, array $deductions, array $settings, array $warnings): array
    {
        $gross = Decimal::add(Decimal::add(Decimal::sub($figures['prorated_gross'], $figures['absence_deduction'], 2), $figures['overtime_pay'], 2), Decimal::add($figures['bonus'], $figures['additions'], 2), 2);
        $gross = Decimal::add($gross, $figures['commission'], 2);
        $left = $gross;
        $total = '0.00';
        foreach ($deductions as $key => $wanted) {
            $wanted = Decimal::round($wanted, 2);
            $taken = Decimal::min($wanted, $left);
            if (Decimal::compare($taken, $wanted) < 0) {
                $warnings[] = $key === 'advance_recovery'
                    ? ['code' => 'advance_capped', 'blocking' => false, 'due' => $wanted, 'recovered' => $taken]
                    : ['code' => 'net_capped', 'blocking' => false, 'deduction' => $key, 'wanted' => $wanted, 'taken' => $taken];
            }
            $deductions[$key] = $taken;
            $left = Decimal::sub($left, $taken, 2);
            $total = Decimal::add($total, $taken, 2);
        }
        $net = $settings['round_net_to'] === '1' ? Decimal::add(Decimal::round($left, 0), '0', 2) : $left;

        return $figures + $deductions + [
            'gross_earned' => $gross,
            'total_deductions' => $total,
            'rounding' => Decimal::sub($net, $left, 2),
            'net_pay' => $net,
            'warnings' => $warnings,
        ];
    }
}
