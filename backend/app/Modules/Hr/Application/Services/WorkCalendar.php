<?php

namespace App\Modules\Hr\Application\Services;

use Carbon\CarbonImmutable;
use Carbon\CarbonPeriod;
use Illuminate\Support\Facades\DB;

/**
 * Which days of a branch are not working days: holidays (of the branch or of every branch) and
 * the weekly off days (the branch override, else the organization's).
 */
class WorkCalendar
{
    public function __construct(private readonly HrSettings $settings) {}

    /**
     * Every date from $from to $to (Y-m-d) → 'holiday', 'weekly_off' or null (a working day).
     *
     * @return array<string, string|null>
     */
    public function days(string $organizationId, string $branchId, string $from, string $to): array
    {
        $offDays = $this->settings->weeklyOffDays($organizationId, $branchId);
        $holidays = array_flip($this->holidays($organizationId, $branchId, $from, $to));
        $days = [];
        foreach (CarbonPeriod::create($from, $to) as $day) {
            $date = $day->toDateString();
            $days[$date] = isset($holidays[$date]) ? 'holiday' : (in_array($day->isoWeekday(), $offDays, true) ? 'weekly_off' : null);
        }

        return $days;
    }

    /**
     * Working days from $from to $to (Y-m-d).
     *
     * @return list<string>
     */
    public function workingDays(string $organizationId, string $branchId, string $from, string $to): array
    {
        return array_keys(array_filter($this->days($organizationId, $branchId, $from, $to), fn (?string $kind) => $kind === null));
    }

    /**
     * Holiday dates of the branch in the range.
     *
     * @return list<string>
     */
    public function holidays(string $organizationId, string $branchId, string $from, string $to): array
    {
        return DB::table('holidays')
            ->where('organization_id', $organizationId)
            ->where(fn ($q) => $q->whereNull('branch_id')->orWhere('branch_id', $branchId))
            ->whereBetween('date', [$from, $to])
            ->pluck('date')
            ->map(fn ($date) => CarbonImmutable::parse((string) $date)->toDateString())
            ->unique()->values()->all();
    }
}
