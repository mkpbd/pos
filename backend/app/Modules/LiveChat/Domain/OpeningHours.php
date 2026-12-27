<?php

namespace App\Modules\LiveChat\Domain;

use Carbon\CarbonImmutable;

/**
 * LC1b: when staff answer the live chat. A day is `[from, to]` in the shop's own time or null
 * (closed); `to` at or before `from` means the next morning (18:00–02:00). No hours at all =
 * always open.
 */
final class OpeningHours
{
    /** In ISO order: Monday first. */
    public const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

    /**
     * @param  array<string, array{0: string, 1: string}|null>|null  $hours
     * @return array{open: bool, opens_at: ?string} `opens_at`: the next opening while closed (null: none)
     */
    public static function at(?array $hours, string $timezone, CarbonImmutable $now): array
    {
        if ($hours === null) {
            return ['open' => true, 'opens_at' => null];
        }
        $today = $now->setTimezone($timezone)->startOfDay();
        // From yesterday, whose evening may reach into today, to the same day next week.
        for ($offset = -1; $offset <= 7; $offset++) {
            $day = $today->addDays($offset);
            $times = $hours[self::DAYS[$day->isoWeekday() - 1]] ?? null;
            if ($times === null) {
                continue;
            }
            $from = $day->setTimeFromTimeString($times[0]);
            $to = $day->setTimeFromTimeString($times[1]);
            if ($to->lessThanOrEqualTo($from)) {
                $to = $day->addDay()->setTimeFromTimeString($times[1]);
            }
            if ($now->lessThan($from)) {
                return ['open' => false, 'opens_at' => $from->toIso8601String()];
            }
            if ($now->lessThan($to)) {
                return ['open' => true, 'opens_at' => null];
            }
        }

        return ['open' => false, 'opens_at' => null];
    }
}
