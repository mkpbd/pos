<?php

namespace App\Modules\LiveChat\Tests\Unit;

use App\Modules\LiveChat\Domain\OpeningHours;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** LC1b: when staff answer the live chat. */
class OpeningHoursTest extends TestCase
{
    /** Monday to Thursday 09:00–21:00, Friday evening until 02:00, closed at the weekend. */
    private const HOURS = [
        'mon' => ['09:00', '21:00'], 'tue' => ['09:00', '21:00'], 'wed' => ['09:00', '21:00'], 'thu' => ['09:00', '21:00'],
        'fri' => ['18:00', '02:00'], 'sat' => null, 'sun' => null,
    ];

    /** @return array<string, array{0: string, 1: bool, 2: ?string}> the moment in Dhaka's time */
    public static function moments(): array
    {
        return [
            'before opening' => ['2026-12-28T08:59:59', false, '2026-12-28T09:00:00+06:00'],
            'at opening' => ['2026-12-28T09:00:00', true, null],
            'the last second' => ['2026-12-28T20:59:59', true, null],
            'at closing: tomorrow' => ['2026-12-28T21:00:00', false, '2026-12-29T09:00:00+06:00'],
            'past midnight of a late evening' => ['2027-01-02T01:59:00', true, null],
            'after that evening: over the weekend' => ['2027-01-02T02:00:00', false, '2027-01-04T09:00:00+06:00'],
        ];
    }

    #[DataProvider('moments')]
    public function test_by_the_shops_own_clock(string $moment, bool $open, ?string $opensAt): void
    {
        $now = CarbonImmutable::parse($moment, 'Asia/Dhaka')->utc();
        $this->assertSame(['open' => $open, 'opens_at' => $opensAt], OpeningHours::at(self::HOURS, 'Asia/Dhaka', $now));
    }

    public function test_no_hours_is_always_open_and_all_days_closed_is_never(): void
    {
        $now = CarbonImmutable::parse('2026-12-28T12:00:00Z');
        $this->assertSame(['open' => true, 'opens_at' => null], OpeningHours::at(null, 'UTC', $now));
        $this->assertSame(['open' => false, 'opens_at' => null], OpeningHours::at(array_fill_keys(OpeningHours::DAYS, null), 'UTC', $now));
    }

    public function test_one_day_a_week_opens_again_next_week(): void
    {
        $hours = ['mon' => ['09:00', '10:00']] + array_fill_keys(OpeningHours::DAYS, null);
        $this->assertSame('2027-01-04T09:00:00+00:00', OpeningHours::at($hours, 'UTC', CarbonImmutable::parse('2026-12-28T10:00:00Z'))['opens_at']);
    }

    public function test_the_same_time_twice_is_the_whole_day(): void
    {
        $hours = array_fill_keys(OpeningHours::DAYS, ['00:00', '00:00']);
        $this->assertTrue(OpeningHours::at($hours, 'UTC', CarbonImmutable::parse('2026-12-28T00:00:00Z'))['open']);
        $this->assertTrue(OpeningHours::at($hours, 'UTC', CarbonImmutable::parse('2026-12-28T23:59:59Z'))['open']);
    }
}
