<?php

namespace App\Modules\Purchasing\Tests\Unit;

use App\Modules\Purchasing\Domain\Reorder\DemandForecast;
use App\Modules\Purchasing\Domain\Reorder\ReorderCalculator;
use App\Modules\Purchasing\Domain\Reorder\ReorderInput;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\TestCase;

/**
 * SC8: the seasonal forecast — last year's window × clamped trend, blended with the recent rate;
 * fallbacks; demand event uplift (category matching is done by the caller).
 */
class DemandForecastTest extends TestCase
{
    /**
     * @param  array{window: string, base: string, has_history: bool}|null  $lastYear
     * @return array{forecast: array<string, ?string>, avg_daily: ?string}
     */
    private function forecast(string $recentSold, ?array $lastYear, int $days = 30, bool $seasonal = true, string $factor = '1'): array
    {
        return DemandForecast::forecast($seasonal, $recentSold, 30, $days, $lastYear, '0.50', '2.00', $factor);
    }

    public function test_seasonal_maths_with_a_known_history(): void
    {
        // recent 45/30 = 1.5; last year 42/21 = 2; trend 45/30 = 1.5; seasonal 3; blend 0.75 + 1.5 = 2.25.
        $r = $this->forecast('45', ['window' => '42', 'base' => '30', 'has_history' => true], 21);

        $this->assertSame([
            'method_used' => 'seasonal', 'recent_avg' => '1.500', 'last_year_avg' => '2.000', 'trend' => '1.500',
            'seasonal_avg' => '3.000', 'event_uplift_percent' => '0.00', 'avg_daily' => '2.250',
        ], $r['forecast']);
        $this->assertSame('2.250000000', $r['avg_daily']);

        // Last year's base was 0: trend 1 (recent 1, last year 2 → blend 1.5).
        $r = $this->forecast('30', ['window' => '60', 'base' => '0', 'has_history' => true]);
        $this->assertSame(['1.000', '2.000', '1.500'], [$r['forecast']['trend'], $r['forecast']['seasonal_avg'], $r['forecast']['avg_daily']]);
    }

    public function test_trend_is_clamped(): void
    {
        // 60 / 10 = 6 → 2.00: seasonal 2 × 2 = 4, blend (2 + 4) / 2 = 3.
        $high = $this->forecast('60', ['window' => '60', 'base' => '10', 'has_history' => true]);
        $this->assertSame(['2.000', '4.000', '3.000'], [$high['forecast']['trend'], $high['forecast']['seasonal_avg'], $high['forecast']['avg_daily']]);

        // 3 / 30 = 0.1 → 0.50: seasonal 1 × 0.5 = 0.5, blend (0.1 + 0.5) / 2 = 0.3.
        $low = $this->forecast('3', ['window' => '30', 'base' => '30', 'has_history' => true]);
        $this->assertSame(['0.500', '0.500', '0.300'], [$low['forecast']['trend'], $low['forecast']['seasonal_avg'], $low['forecast']['avg_daily']]);
    }

    public function test_blend_never_goes_below_the_recent_rate(): void
    {
        // recent 3; last year 1 × trend 1 = 1; half-half would be 2 → stays at 3.
        $r = $this->forecast('90', ['window' => '30', 'base' => '90', 'has_history' => true]);

        $this->assertSame('seasonal', $r['forecast']['method_used']);
        $this->assertSame('1.000', $r['forecast']['seasonal_avg']);
        $this->assertSame('3.000', $r['forecast']['avg_daily']);
        $this->assertNull($r['avg_daily'], 'equal to the recent rate: the SC1 arithmetic runs');
    }

    public function test_falls_back_to_the_recent_rate(): void
    {
        $recentOnly = ['method_used' => 'recent', 'recent_avg' => '1.500', 'last_year_avg' => null, 'trend' => null, 'seasonal_avg' => null, 'event_uplift_percent' => '0.00', 'avg_daily' => '1.500'];

        // Under 365 days of history, no sales last year at all, or the `recent` method.
        $this->assertSame(['forecast' => $recentOnly, 'avg_daily' => null], $this->forecast('45', ['window' => '90', 'base' => '30', 'has_history' => false]));
        $this->assertSame(['forecast' => $recentOnly, 'avg_daily' => null], $this->forecast('45', null));
        $this->assertSame(['forecast' => $recentOnly, 'avg_daily' => null], $this->forecast('45', ['window' => '90', 'base' => '30', 'has_history' => true], seasonal: false, factor: '1.5'));

        // Last year's window sold nothing: recent, the computed last-year figures shown.
        $r = $this->forecast('45', ['window' => '0', 'base' => '30', 'has_history' => true]);
        $this->assertSame(['recent', '0.000', '1.500', '0.000', '1.500'], [
            $r['forecast']['method_used'], $r['forecast']['last_year_avg'], $r['forecast']['trend'], $r['forecast']['seasonal_avg'], $r['forecast']['avg_daily'],
        ]);
        $this->assertNull($r['avg_daily']);
    }

    public function test_event_uplift_applies_to_the_base_rate(): void
    {
        $r = $this->forecast('30', null, factor: '1.5');

        $this->assertSame(['recent', '50.00', '1.500'], [$r['forecast']['method_used'], $r['forecast']['event_uplift_percent'], $r['forecast']['avg_daily']]);
        $this->assertSame('1.500000000', $r['avg_daily']);
    }

    public function test_uplift_factor_takes_the_largest_event_per_day_over_the_window(): void
    {
        $today = CarbonImmutable::parse('2027-03-01');
        $eid = ['starts_on' => '2027-03-01', 'ends_on' => '2027-03-05', 'uplift_percent' => '100.00'];
        $winter = ['starts_on' => '2027-02-20', 'ends_on' => '2027-03-02', 'uplift_percent' => '20.00'];
        $puja = ['starts_on' => '2027-03-09', 'ends_on' => '2027-03-20', 'uplift_percent' => '50.00'];
        $slump = ['starts_on' => '2027-03-01', 'ends_on' => '2027-03-10', 'uplift_percent' => '-50.00'];

        $this->assertSame('1', DemandForecast::upliftFactor([], $today, 10));
        // Overlap: days 1–2 take 100 (not 20 or 120); 5 days × 2 + 5 days × 1 over 10 days.
        $this->assertSame('1.500000000', DemandForecast::upliftFactor([$eid, $winter], $today, 10));
        // Partial overlap: only 9 and 10 March fall inside the window.
        $this->assertSame('1.100000000', DemandForecast::upliftFactor([$puja], $today, 10));
        // A lowering event: days 1–2 take +20, the other 8 days −50.
        $this->assertSame('0.640000000', DemandForecast::upliftFactor([$winter, $slump], $today, 10));
    }

    public function test_calculator_uses_the_forecast_rate(): void
    {
        $s = ReorderCalculator::calculate(new ReorderInput(
            onHand: '10', onOrder: '0', inTransit: '0', sold: '45', velocityDays: 30, minQty: '0', maxQty: null,
            leadTimeDays: 4, safetyDays: 3, coverageDays: 14, avgDaily: '2.250000000',
        ));

        // ceil(2.25 × 7) = 16; + ceil(2.25 × 14) = 32 → 48; 48 − 10 = 38.
        $this->assertSame(['2.250', '16.000', '48.000', '38.000', '4.4'], [$s->avgDaily, $s->reorderPoint, $s->target, $s->suggestedPurchase, $s->daysOfCover]);
    }
}
