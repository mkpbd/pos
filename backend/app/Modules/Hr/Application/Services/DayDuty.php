<?php

namespace App\Modules\Hr\Application\Services;

use App\Modules\Hr\Infrastructure\Models\Shift;
use Carbon\CarbonImmutable;

/**
 * HR3b: what one employee is expected to do on one day — a rostered shift, a rostered day off, or
 * the usual hours of the HR settings (which the calendar may make a holiday / weekly off).
 */
final class DayDuty
{
    public function __construct(
        public readonly string $date,
        /** shift | off | usual */
        public readonly string $kind,
        public readonly ?Shift $shift,
        /** The calendar's say: holiday | weekly_off | null. */
        public readonly ?string $calendar,
        public readonly ?CarbonImmutable $start,
        public readonly ?CarbonImmutable $end,
        /** Paid working minutes the day is judged by (overtime starts after them). */
        public readonly int $workMinutes,
    ) {}

    /** A rostered shift is a working day even on a holiday; a rostered off day never is. */
    public function working(): bool
    {
        return $this->kind === 'shift' || ($this->kind === 'usual' && $this->calendar === null);
    }

    /** The status a day without a row (and without leave) gets: holiday / weekly_off / null = unmarked. */
    public function defaultStatus(): ?string
    {
        return match ($this->kind) {
            'shift' => null,
            'off' => 'weekly_off',
            default => $this->calendar,
        };
    }

    public function lateMinutes(CarbonImmutable $clockIn): int
    {
        return $this->start === null ? 0 : max(0, intdiv($clockIn->getTimestamp() - $this->start->getTimestamp(), 60));
    }

    public function earlyMinutes(CarbonImmutable $clockOut): int
    {
        return $this->end === null ? 0 : max(0, intdiv($this->end->getTimestamp() - $clockOut->getTimestamp(), 60));
    }

    /**
     * Judges clock times: `late` past the start plus the grace, `half_day` under the threshold,
     * overtime suggested beyond the working minutes.
     *
     * @return array{status: string, late_minutes: int, early_minutes: int, worked_minutes: ?int, suggested_overtime_minutes: int}
     */
    public function judge(CarbonImmutable $clockIn, ?CarbonImmutable $clockOut, int $graceMinutes, int $halfDayAfterMinutes): array
    {
        $worked = $clockOut === null ? null : max(0, intdiv($clockOut->getTimestamp() - $clockIn->getTimestamp(), 60));
        $late = $this->start !== null && $clockIn->gt($this->start->addMinutes($graceMinutes));

        return [
            'status' => $worked !== null && $worked < $halfDayAfterMinutes ? 'half_day' : ($late ? 'late' : 'present'),
            'late_minutes' => $this->lateMinutes($clockIn),
            'early_minutes' => $clockOut === null ? 0 : $this->earlyMinutes($clockOut),
            'worked_minutes' => $worked,
            'suggested_overtime_minutes' => $worked === null ? 0 : max(0, $worked - $this->workMinutes),
        ];
    }

    /** A night shift that started on this date is still running at $at (the clock-out is tomorrow). */
    public function runningAt(CarbonImmutable $at, int $graceMinutes = 0): bool
    {
        return $this->kind === 'shift' && $this->shift?->crossesMidnight() && $this->end !== null && $at->lte($this->end->addMinutes($graceMinutes));
    }

    /**
     * @return array{kind: string, shift: ?array{id: string, code: string, name: string, starts_at: string, ends_at: string, crosses_midnight: bool, color: ?string}, starts_at: ?string, ends_at: ?string, work_minutes: int}
     */
    public function present(): array
    {
        return [
            'kind' => $this->kind,
            'shift' => $this->shift === null ? null : [
                'id' => $this->shift->id,
                'code' => $this->shift->code,
                'name' => $this->shift->name,
                'starts_at' => $this->shift->start(),
                'ends_at' => $this->shift->end(),
                'crosses_midnight' => $this->shift->crossesMidnight(),
                'color' => $this->shift->color,
            ],
            'starts_at' => $this->start?->format('H:i'),
            'ends_at' => $this->end?->format('H:i'),
            'work_minutes' => $this->workMinutes,
        ];
    }
}
