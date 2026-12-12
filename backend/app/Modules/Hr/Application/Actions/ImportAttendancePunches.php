<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Hr\Application\Services\DayDuty;
use App\Modules\Hr\Application\Services\DutyExpectation;
use App\Modules\Hr\Application\Services\HrSettings;
use App\Modules\Hr\Infrastructure\Models\AttendanceDay;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Carbon\CarbonImmutable;
use Carbon\Exceptions\InvalidFormatException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * HR3b: imports the punch log a fingerprint / face device exports as CSV. Each line is one punch:
 * an employee id (the employee code, or the number in it — device user 7 is EMP-000007), a time,
 * and optionally whether it was in or out. Punches are grouped per employee and duty day (a punch
 * after midnight during a night shift belongs to the day the shift started): the first (or first
 * "in") punch clocks in, the last (or last "out") clocks out, and the day is judged like the clock
 * (late, half day, early leave, suggested overtime) against the duty roster.
 *
 * Rows on leave and rows a manager corrected by hand are left alone; future days and days outside
 * the employment are skipped. A dry run reports the same without writing.
 */
class ImportAttendancePunches
{
    public const MAX_ROWS = 20000;

    public const MAX_DAYS = 62;

    private const ID_COLUMNS = ['employeecode', 'empcode', 'code', 'employeeid', 'empid', 'employeeno', 'empno', 'userid', 'user', 'id', 'no', 'badge', 'badgeno', 'pin', 'enrollno', 'enrollid', 'acno', 'ac', 'personid', 'staffid', 'deviceid'];

    private const TIME_COLUMNS = ['datetime', 'timestamp', 'punchtime', 'checktime', 'attendancetime', 'logtime', 'time', 'punch', 'date'];

    private const DATE_COLUMNS = ['date', 'punchdate', 'attendancedate', 'logdate'];

    private const DIRECTION_COLUMNS = ['state', 'status', 'direction', 'type', 'inout', 'checktype', 'punchtype', 'io', 'mode'];

    private const DATE_FORMATS = ['d/m/Y H:i:s', 'd/m/Y H:i', 'd-m-Y H:i:s', 'd-m-Y H:i', 'd.m.Y H:i:s', 'd.m.Y H:i', 'Y/m/d H:i:s', 'Y/m/d H:i'];

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly HrSettings $settings,
        private readonly DutyExpectation $duty,
        private readonly OrganizationDate $date,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @return array{dry_run: bool, rows: int, employees: int, days: int, created: int, updated: int, unchanged: int, skipped: array{future: int, not_employed: int, corrected: int, leave: int}, unknown_ids: list<string>, bad_rows: list<array{line: int, reason: string}>, preview: list<array<string, mixed>>}
     */
    public function __invoke(TenantUser $actor, string $branchId, UploadedFile $file, bool $dryRun): array
    {
        $organizationId = $this->tenant->requireOrganization();
        if (! $actor->canAccessBranch($branchId)) {
            throw ValidationException::withMessages(['branch_id' => ['The selected branch does not exist.']]);
        }
        $timezone = $this->date->timezone();
        $today = $this->date->today();
        $settings = $this->settings->get($organizationId);

        ['punches' => $punches, 'rows' => $rowCount, 'bad' => $bad] = $this->parse($file, $timezone);
        $employees = Employee::query()->where('branch_id', $branchId)->get();
        $byCode = $employees->keyBy(fn (Employee $e) => strtoupper($e->code));
        $byNumber = $employees->keyBy(fn (Employee $e) => (string) (int) preg_replace('/\D/', '', $e->code));

        // Punches per employee, in time order; unknown ids reported.
        $unknown = [];
        $perEmployee = [];
        foreach ($punches as $punch) {
            $id = strtoupper(trim($punch['id']));
            $employee = $byCode[$id] ?? (ctype_digit($id) ? $byNumber[(string) (int) $id] ?? null : null);
            if ($employee === null) {
                $unknown[$id] = true;

                continue;
            }
            $perEmployee[$employee->id][] = $punch;
        }
        if ($perEmployee === []) {
            throw new BusinessRuleViolation('IMPORT_EMPTY', 'No punch in the file belongs to an employee of this branch.', ['unknown_ids' => array_map('strval', array_slice(array_keys($unknown), 0, 50))], 422);
        }
        $times = array_merge(...array_values(array_map(fn ($list) => array_column($list, 'at'), $perEmployee)));
        $first = min($times)->setTimezone($timezone)->subDay()->toDateString();
        $last = max($times)->setTimezone($timezone)->toDateString();
        if (CarbonImmutable::parse($first)->diffInDays(CarbonImmutable::parse($last)) > self::MAX_DAYS) {
            throw new BusinessRuleViolation('IMPORT_INVALID', 'The file spans more than '.self::MAX_DAYS.' days; import it in parts.', [], 422);
        }
        $duties = $this->duty->resolve($organizationId, $branchId, array_keys($perEmployee), $first, $last);

        // Group into duty days: in = first (or first "in") punch, out = last (or last "out") punch.
        $days = [];
        foreach ($perEmployee as $employeeId => $list) {
            usort($list, fn ($a, $b) => $a['at'] <=> $b['at']);
            foreach ($list as $punch) {
                /** @var CarbonImmutable $at */
                $at = $punch['at'];
                $local = $at->setTimezone($timezone)->toDateString();
                $previous = CarbonImmutable::parse($local)->subDay()->toDateString();
                $date = isset($duties[$employeeId][$previous]) && $duties[$employeeId][$previous]->runningAt($at, 240) ? $previous : $local;
                $group = &$days[$employeeId][$date];
                $group ??= ['in' => null, 'out' => null, 'first' => null, 'last' => null];
                $group['first'] ??= $at;
                $group['last'] = $at;
                if ($punch['direction'] === 'in') {
                    $group['in'] ??= $at;
                } elseif ($punch['direction'] === 'out') {
                    $group['out'] = $at;
                }
                unset($group);
            }
        }

        $result = ['dry_run' => $dryRun, 'rows' => $rowCount, 'employees' => count($perEmployee), 'days' => 0, 'created' => 0, 'updated' => 0, 'unchanged' => 0,
            'skipped' => ['future' => 0, 'not_employed' => 0, 'corrected' => 0, 'leave' => 0], 'unknown_ids' => array_map('strval', array_slice(array_keys($unknown), 0, 50)), 'bad_rows' => $bad, 'preview' => []];
        $write = function () use (&$result, $days, $employees, $duties, $settings, $today, $organizationId, $branchId, $actor, $dryRun) {
            $existing = AttendanceDay::query()->whereIn('employee_id', array_keys($days))->whereBetween('date', [min($allDates = array_merge(...array_values(array_map('array_keys', $days)))), max($allDates)])
                ->when(! $dryRun, fn ($q) => $q->lockForUpdate())->get()->groupBy('employee_id');
            foreach ($days as $employeeId => $dates) {
                /** @var Employee $employee */
                $employee = $employees->find($employeeId);
                ksort($dates);
                foreach ($dates as $date => $group) {
                    $result['days']++;
                    $in = $group['in'] ?? $group['first'];
                    $out = $group['out'] ?? ($group['last']->gt($in) ? $group['last'] : null);
                    $preview = ['employee' => ['id' => $employee->id, 'code' => $employee->code, 'name' => $employee->name], 'date' => $date, 'clock_in_at' => $in->toIso8601String(), 'clock_out_at' => $out?->toIso8601String()];
                    $skip = match (true) {
                        $date > $today => 'future',
                        $date < $employee->joined_on->toDateString() || ($employee->left_on !== null && $date > $employee->left_on->toDateString()) => 'not_employed',
                        default => null,
                    };
                    /** @var AttendanceDay|null $day */
                    $day = ($existing[$employeeId] ?? collect())->first(fn (AttendanceDay $d) => $d->date->toDateString() === $date);
                    $skip ??= match (true) {
                        $day?->corrected_at !== null => 'corrected',
                        $day?->status === 'leave' => 'leave',
                        default => null,
                    };
                    if ($skip !== null) {
                        $result['skipped'][$skip]++;
                        self::preview($result, $preview + ['status' => $day?->status, 'late_minutes' => 0, 'early_minutes' => 0, 'action' => 'skipped', 'reason' => $skip]);

                        continue;
                    }
                    /** @var DayDuty $duty */
                    $duty = $duties[$employeeId][$date];
                    $judged = $duty->judge($in, $out, $settings['late_after_minutes'], $settings['half_day_after_minutes']);
                    $before = $day === null ? [] : self::snapshot($day);
                    $day ??= new AttendanceDay(['organization_id' => $organizationId, 'employee_id' => $employeeId, 'date' => $date, 'branch_id' => $branchId]);
                    // UTC: a datetime cast stores the wall-clock of the instance's own zone.
                    $day->fill($judged + ['shift_id' => $duty->shift?->id, 'clock_in_at' => $in->utc(), 'clock_out_at' => $out?->utc(), 'leave_request_id' => null, 'source' => 'import']);
                    [$old, $new] = Changes::between($before, self::snapshot($day));
                    $action = ! $day->exists ? 'created' : ($new === [] ? 'unchanged' : 'updated');
                    $result[$action]++;
                    self::preview($result, $preview + ['status' => $day->status, 'late_minutes' => $day->late_minutes, 'early_minutes' => $day->early_minutes, 'action' => $action, 'reason' => null]);
                    if ($dryRun || $action === 'unchanged') {
                        continue;
                    }
                    $day->marked_by = (string) $actor->getAuthIdentifier();
                    $day->save();
                    $this->audit->record('attendance.imported', $day, $old, $new, ['employee_id' => $employeeId, 'date' => $date]);
                }
            }
        };
        $dryRun ? $write() : DB::transaction($write);

        return $result;
    }

    /**
     * @param  array<string, mixed>  $result
     * @param  array<string, mixed>  $row
     */
    private static function preview(array &$result, array $row): void
    {
        if (count($result['preview']) < 200) {
            $result['preview'][] = $row;
        }
    }

    /**
     * Reads the CSV: finds the id, time (or date + time) and direction columns by their headers.
     *
     * @return array{punches: list<array{id: string, at: CarbonImmutable, direction: ?string}>, rows: int, bad: list<array{line: int, reason: string}>}
     */
    private function parse(UploadedFile $file, string $timezone): array
    {
        $handle = fopen($file->getRealPath(), 'r');
        if ($handle === false) {
            throw new BusinessRuleViolation('IMPORT_BAD_FILE', 'The file could not be read.', [], 422);
        }
        try {
            $firstLine = (string) fgets($handle);
            $firstLine = preg_replace('/^\xEF\xBB\xBF/', '', $firstLine) ?? $firstLine;
            $delimiter = collect([',', ';', "\t"])->sortByDesc(fn ($d) => substr_count($firstLine, $d))->first();
            $headers = array_map(fn ($h) => strtolower((string) preg_replace('/[^a-z0-9]/i', '', (string) $h)), str_getcsv($firstLine, $delimiter, '"', '\\'));
            $column = fn (array $candidates, array $except = []) => collect($candidates)->map(fn ($c) => array_search($c, $headers, true))->first(fn ($i) => $i !== false && ! in_array($i, $except, true));
            $timeColumn = $column(self::TIME_COLUMNS);
            $idColumn = $column(self::ID_COLUMNS, [$timeColumn]);
            $dateColumn = $column(self::DATE_COLUMNS, [$timeColumn, $idColumn]);
            $directionColumn = $column(self::DIRECTION_COLUMNS, [$timeColumn, $idColumn, $dateColumn]);
            if ($idColumn === null || $timeColumn === null) {
                throw new BusinessRuleViolation('IMPORT_BAD_HEADERS', 'The file needs an employee column (e.g. "Employee code" or "User ID") and a time column (e.g. "Time" or "Date time").', ['headers' => array_values(array_filter($headers))], 422);
            }

            $punches = [];
            $bad = [];
            $rows = 0;
            $line = 1;
            while (($cells = fgetcsv($handle, 0, $delimiter, '"', '\\')) !== false) {
                $line++;
                if ($cells === [null] || implode('', $cells) === '') {
                    continue;
                }
                if (++$rows > self::MAX_ROWS) {
                    throw new BusinessRuleViolation('IMPORT_TOO_MANY_ROWS', 'The file has more than '.self::MAX_ROWS.' punches; split it.', ['max' => self::MAX_ROWS], 422);
                }
                $id = trim((string) ($cells[$idColumn] ?? ''));
                $time = trim((string) ($cells[$timeColumn] ?? ''));
                if ($dateColumn !== null && ! preg_match('/\d{4}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2}/', $time)) {
                    $time = trim((string) ($cells[$dateColumn] ?? '')).' '.$time;
                }
                $at = $this->parseTime($time, $timezone);
                if ($id === '' || $at === null) {
                    if (count($bad) < 20) {
                        $bad[] = ['line' => $line, 'reason' => $id === '' ? 'no employee id' : "unreadable time \"{$time}\""];
                    }

                    continue;
                }
                $punches[] = ['id' => $id, 'at' => $at, 'direction' => $directionColumn === null ? null : self::direction((string) ($cells[$directionColumn] ?? ''))];
            }
            if ($rows === 0) {
                throw new BusinessRuleViolation('IMPORT_EMPTY', 'The file has no punches.', [], 422);
            }

            return ['punches' => $punches, 'rows' => $rows, 'bad' => $bad];
        } finally {
            fclose($handle);
        }
    }

    private function parseTime(string $value, string $timezone): ?CarbonImmutable
    {
        if ($value === '') {
            return null;
        }
        foreach (self::DATE_FORMATS as $format) {
            try {
                $parsed = CarbonImmutable::createFromFormat($format, $value, $timezone);
                if ($parsed !== false && $parsed->format($format) === $value) {
                    return $parsed;
                }
            } catch (InvalidFormatException) {
                continue;
            }
        }
        try {
            return CarbonImmutable::parse($value, $timezone);
        } catch (InvalidFormatException) {
            return null;
        }
    }

    /** "in" / "out" from what devices write: C/In, Check-Out, IN, 0 (in) / 1 (out), I / O. */
    private static function direction(string $value): ?string
    {
        $v = strtolower(trim($value));

        return match (true) {
            $v === '' => null,
            str_contains($v, 'out') || $v === '1' || $v === 'o' => 'out',
            str_contains($v, 'in') || $v === '0' || $v === 'i' => 'in',
            default => null,
        };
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
            'worked_minutes' => $day->worked_minutes,
            'late_minutes' => (int) $day->late_minutes,
            'early_minutes' => (int) $day->early_minutes,
            'suggested_overtime_minutes' => (int) $day->suggested_overtime_minutes,
            'source' => $day->source,
        ];
    }
}
