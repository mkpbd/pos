<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Hr\Application\Queries\AttendanceSheet;
use App\Modules\Hr\Application\Services\DutyExpectation;
use App\Modules\Hr\Infrastructure\Models\AttendanceDay;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Saves a branch's attendance sheet for one day (today or a past day — corrections allowed).
 * Each changed row is audited old → new. `overtime_minutes` is the approved overtime (left as it
 * was when not sent). Leave is marked by approving a leave request, so `leave` is only accepted
 * on a row that already is leave.
 *
 * HR3b: the minutes late / left early are worked out from the day's duty (roster shift or usual
 * hours). Changing the clock times of a row the clock or a device wrote needs a reason (the
 * note) and is recorded as a manual correction (`corrected_at` / `corrected_by`); a later device
 * import leaves corrected rows alone.
 */
class SaveAttendanceSheet
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly OrganizationDate $today,
        private readonly DutyExpectation $duty,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  list<array{employee_id: string, status: string, clock_in_at?: ?string, clock_out_at?: ?string, overtime_minutes?: ?int, note?: ?string}>  $rows
     * @return int rows changed
     */
    public function __invoke(TenantUser $actor, string $branchId, string $date, array $rows): int
    {
        $organizationId = $this->tenant->requireOrganization();
        if (! $actor->canAccessBranch($branchId)) {
            throw ValidationException::withMessages(['branch_id' => ['The selected branch does not exist.']]);
        }
        if ($date > $this->today->today()) {
            throw ValidationException::withMessages(['date' => ['Attendance cannot be marked for a future date.']]);
        }
        $employees = AttendanceSheet::employees($branchId, $date)->keyBy('id');
        foreach ($rows as $i => $row) {
            if (! isset($employees[$row['employee_id']])) {
                throw ValidationException::withMessages(["rows.{$i}.employee_id" => ['This employee is not on the sheet of that branch and day.']]);
            }
        }
        $duties = $this->duty->resolve($organizationId, $branchId, array_column($rows, 'employee_id'), $date, $date);

        return DB::transaction(function () use ($organizationId, $actor, $branchId, $date, $rows, $duties) {
            $existing = AttendanceDay::query()->whereIn('employee_id', array_column($rows, 'employee_id'))->where('date', $date)
                ->lockForUpdate()->get()->keyBy('employee_id');
            $changed = 0;
            foreach ($rows as $i => $data) {
                /** @var AttendanceDay|null $day */
                $day = $existing[$data['employee_id']] ?? null;
                if ($data['status'] === 'leave' && $day?->status !== 'leave') {
                    throw ValidationException::withMessages(["rows.{$i}.status" => ['Leave is marked by approving a leave request.']]);
                }
                $before = $day === null ? [] : self::snapshot($day);
                $duty = $duties[$data['employee_id']][$date];
                $day ??= new AttendanceDay([
                    'organization_id' => $organizationId,
                    'employee_id' => $data['employee_id'],
                    'date' => $date,
                    'source' => 'sheet',
                    'shift_id' => $duty->shift?->id,
                ]);
                $day->branch_id ??= $branchId;
                $day->status = $data['status'];
                if ($data['status'] !== 'leave') {
                    $day->leave_request_id = null;
                }
                foreach (['clock_in_at', 'clock_out_at'] as $key) {
                    if (array_key_exists($key, $data)) {
                        // UTC: a datetime cast stores the wall-clock of the instance's own zone.
                        $day->{$key} = $data[$key] === null ? null : Carbon::parse($data[$key])->utc();
                    }
                }
                if ($day->clock_out_at !== null && ($day->clock_in_at === null || $day->clock_out_at->lt($day->clock_in_at))) {
                    throw ValidationException::withMessages(["rows.{$i}.clock_out_at" => ['The clock-out time must be after the clock-in time.']]);
                }
                if (array_key_exists('note', $data)) {
                    $day->note = filled($data['note']) ? trim((string) $data['note']) : null;
                }
                $timesChanged = $before !== [] && ($before['clock_in_at'] !== $day->clock_in_at?->toIso8601String() || $before['clock_out_at'] !== $day->clock_out_at?->toIso8601String());
                if ($timesChanged && in_array($day->source, ['clock', 'import'], true)) {
                    if ($day->note === null) {
                        throw ValidationException::withMessages(["rows.{$i}.note" => ['Give a reason for changing the clock times.']]);
                    }
                    $day->corrected_at = CarbonImmutable::now();
                    $day->corrected_by = (string) $actor->getAuthIdentifier();
                }
                $day->worked_minutes = $day->clock_in_at !== null && $day->clock_out_at !== null
                    ? intdiv($day->clock_out_at->getTimestamp() - $day->clock_in_at->getTimestamp(), 60)
                    : null;
                $day->late_minutes = $day->clock_in_at === null ? 0 : $duty->lateMinutes(CarbonImmutable::instance($day->clock_in_at));
                $day->early_minutes = $day->clock_out_at === null ? 0 : $duty->earlyMinutes(CarbonImmutable::instance($day->clock_out_at));
                if (array_key_exists('overtime_minutes', $data) && $data['overtime_minutes'] !== null) {
                    $day->overtime_minutes = (int) $data['overtime_minutes'];
                }

                [$old, $new] = Changes::between($before, self::snapshot($day));
                if ($new === [] && $day->exists) {
                    continue;
                }
                $day->marked_by = (string) $actor->getAuthIdentifier();
                $day->save();
                $changed++;
                $this->audit->record('attendance.marked', $day, $old, $new, ['employee_id' => $day->employee_id, 'date' => $date]);
            }

            return $changed;
        });
    }

    /**
     * @return array<string, mixed>
     */
    private static function snapshot(AttendanceDay $day): array
    {
        return [
            'status' => $day->status,
            'clock_in_at' => $day->clock_in_at?->toIso8601String(),
            'clock_out_at' => $day->clock_out_at?->toIso8601String(),
            'late_minutes' => (int) $day->late_minutes,
            'early_minutes' => (int) $day->early_minutes,
            'overtime_minutes' => (int) $day->overtime_minutes,
            'note' => $day->note,
            'corrected_at' => $day->corrected_at?->toIso8601String(),
        ];
    }
}
