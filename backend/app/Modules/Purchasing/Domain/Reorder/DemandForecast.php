<?php

namespace App\Modules\Purchasing\Domain\Reorder;

use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;

/**
 * The daily demand a reorder plans for (SC8) — pure: no database, the day is passed in.
 * D = lead time + safety days + coverage days (the days the order must cover).
 *
 *   recent_avg    = net sold in the last velocity_days / velocity_days (SC1)
 *   last_year_avg = net sold in last year's D days from today − 364 (same weekdays) / D
 *   trend         = sold in the last velocity_days / sold in the same days a year earlier,
 *                   clamped to [trend_min, trend_max]; 1 when last year's base is 0
 *   seasonal_avg  = last_year_avg × trend
 *   base          = max(recent_avg, 0.5 × recent_avg + 0.5 × seasonal_avg) when seasonal is
 *                   used; recent_avg when the method is `recent`, the variant has under 365
 *                   days of sales history in the store, or last year's window sold nothing
 *   avg_daily     = base × the mean over the D days of (1 + uplift / 100), where a day's uplift
 *                   is the largest of the demand events covering it (0 outside events)
 *
 * The `recent` method ignores events: it keeps the SC1 numbers exactly.
 */
final class DemandForecast
{
    private const SCALE = 9;

    /**
     * The `forecast` block of a suggestion, and the exact rate for the calculator (`avg_daily`,
     * null when it equals the SC1 rate, so the SC1 arithmetic runs unchanged).
     *
     * @param  array{window: string, base: string, has_history: bool}|null  $lastYear  null = no sales in last year's ranges
     * @param  string  $upliftFactor  {@see self::upliftFactor()}
     * @return array{forecast: array{method_used: string, recent_avg: string, last_year_avg: ?string, trend: ?string, seasonal_avg: ?string, event_uplift_percent: string, avg_daily: string}, avg_daily: ?string}
     */
    public static function forecast(
        bool $seasonal,
        string $recentSold,
        int $velocityDays,
        int $days,
        ?array $lastYear,
        string $trendMin,
        string $trendMax,
        string $upliftFactor,
    ): array {
        $recent = Decimal::div(Decimal::max($recentSold, '0'), (string) $velocityDays, self::SCALE);
        $lastYearAvg = $trend = $seasonalAvg = null;
        $base = $recent;
        $method = 'recent';

        if ($seasonal && $lastYear !== null && $lastYear['has_history'] && $days > 0) {
            $lastYearAvg = Decimal::div($lastYear['window'], (string) $days, self::SCALE);
            $trend = Decimal::isZero($lastYear['base']) ? '1'
                : Decimal::min(Decimal::max(Decimal::div(Decimal::max($recentSold, '0'), $lastYear['base'], self::SCALE), $trendMin), $trendMax);
            $seasonalAvg = Decimal::mul($lastYearAvg, $trend, self::SCALE);
            if (! Decimal::isZero($lastYear['window'])) {
                $method = 'seasonal';
                // Blend: last year's season counts half, so one odd year cannot dominate; and the
                // forecast never drops below the recent rate — a quiet season last year must not
                // cut an order below what this month's sales already need.
                $half = Decimal::div(Decimal::add($recent, $seasonalAvg, self::SCALE), '2', self::SCALE);
                $base = Decimal::max($recent, $half);
            }
        }

        $factor = $seasonal ? $upliftFactor : '1';
        $avg = Decimal::mul($base, $factor, self::SCALE);

        return [
            'forecast' => [
                'method_used' => $method,
                'recent_avg' => Decimal::round($recent, 3),
                'last_year_avg' => $lastYearAvg === null ? null : Decimal::round($lastYearAvg, 3),
                'trend' => $trend === null ? null : Decimal::round($trend, 3),
                'seasonal_avg' => $seasonalAvg === null ? null : Decimal::round($seasonalAvg, 3),
                'event_uplift_percent' => Decimal::round(Decimal::mul(Decimal::sub($factor, '1', self::SCALE), '100', self::SCALE), 2),
                'avg_daily' => Decimal::round($avg, 3),
            ],
            'avg_daily' => Decimal::compare($avg, $recent) === 0 ? null : $avg,
        ];
    }

    /**
     * The mean over the D days from `$today` of (1 + uplift / 100); a day's uplift is the largest
     * of the events covering it, 0 when none does. '1' without events.
     *
     * @param  list<array{starts_on: string, ends_on: string, uplift_percent: string}>  $events  dates Y-m-d, already matched to the variant's category
     */
    public static function upliftFactor(array $events, CarbonImmutable $today, int $days): string
    {
        if ($events === [] || $days <= 0) {
            return '1';
        }
        $sum = '0';
        for ($i = 0; $i < $days; $i++) {
            $date = $today->addDays($i)->toDateString();
            $uplift = null;
            foreach ($events as $event) {
                if ($event['starts_on'] <= $date && $date <= $event['ends_on']) {
                    $uplift = $uplift === null ? $event['uplift_percent'] : Decimal::max($uplift, $event['uplift_percent']);
                }
            }
            $sum = Decimal::add($sum, $uplift === null ? '1' : Decimal::add('1', Decimal::div($uplift, '100', self::SCALE), self::SCALE), self::SCALE);
        }

        return Decimal::div($sum, (string) $days, self::SCALE);
    }
}
