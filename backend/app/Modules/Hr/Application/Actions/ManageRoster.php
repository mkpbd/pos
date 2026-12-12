<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\RosterEntry;
use App\Modules\Hr\Infrastructure\Models\Shift;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * HR3a: write a branch's duty roster. `save` sets cells (a shift, a day off, or none = back to the
 * HR settings) for employees of the branch employed that day; past days may be corrected. `copy`
 * repeats a pattern of up to 14 days (e.g. last week) over a later range of up to 62 days.
 * Every changed cell is audited old → new (`roster.updated`).
 */
class ManageRoster
{
    public const MAX_PATTERN_DAYS = 14;

    public const MAX_TARGET_DAYS = 62;

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  list<array{employee_id: string, date: string, kind: ?string, shift_id?: ?string, note?: ?string}>  $cells
     * @return int cells changed
     */
    public function save(TenantUser $actor, string $branchId, array $cells): int
    {
        $organizationId = $this->assertBranch($actor, $branchId);
        $dates = array_column($cells, 'date');
        $employees = $this->employees($branchId, min($dates), max($dates));
        $shifts = $this->shifts($branchId, array_filter(array_column($cells, 'shift_id')));
        $seen = [];
        foreach ($cells as $i => $cell) {
            $employee = $employees[$cell['employee_id']] ?? null;
            if ($employee === null || ! self::employedOn($employee, $cell['date'])) {
                throw ValidationException::withMessages(["cells.{$i}.employee_id" => ['This employee does not work at this branch on that day.']]);
            }
            $key = $cell['employee_id'].'|'.$cell['date'];
            if (isset($seen[$key])) {
                throw ValidationException::withMessages(["cells.{$i}.date" => ['The same employee and day is listed twice.']]);
            }
            $seen[$key] = true;
            if ($cell['kind'] === 'shift' && ! isset($shifts[$cell['shift_id'] ?? ''])) {
                throw ValidationException::withMessages(["cells.{$i}.shift_id" => ['Choose an active shift of this branch.']]);
            }
        }

        return $this->write($organizationId, $branchId, $cells)['changed'];
    }

    /**
     * Repeats the pattern of source_from..source_to (≤ 14 days) day by day over target_from..target_to
     * (≤ 62 days, after the pattern). Employees without an entry on a pattern day keep that target
     * day as it is; with `overwrite` false existing target entries are kept too. Employees not
     * employed on a target day and shifts since switched off are skipped.
     *
     * @return array{created: int, updated: int, skipped: int}
     */
    public function copy(TenantUser $actor, string $branchId, string $sourceFrom, string $sourceTo, string $targetFrom, string $targetTo, bool $overwrite): array
    {
        $organizationId = $this->assertBranch($actor, $branchId);
        $source = CarbonImmutable::parse($sourceFrom);
        $length = (int) $source->diffInDays(CarbonImmutable::parse($sourceTo)) + 1;
        $target = CarbonImmutable::parse($targetFrom);
        $targetDays = (int) $target->diffInDays(CarbonImmutable::parse($targetTo)) + 1;
        if ($length > self::MAX_PATTERN_DAYS) {
            throw ValidationException::withMessages(['source_to' => ['Copy at most '.self::MAX_PATTERN_DAYS.' days at a time.']]);
        }
        if ($targetDays > self::MAX_TARGET_DAYS) {
            throw ValidationException::withMessages(['target_to' => ['Fill at most '.self::MAX_TARGET_DAYS.' days at a time.']]);
        }
        if ($targetFrom <= $sourceTo) {
            throw ValidationException::withMessages(['target_from' => ['The days to fill must come after the days copied.']]);
        }

        $pattern = RosterEntry::query()->where('branch_id', $branchId)->whereBetween('date', [$sourceFrom, $sourceTo])->get()
            ->groupBy(fn (RosterEntry $e) => $e->date->toDateString());
        $employees = $this->employees($branchId, $targetFrom, $targetTo);
        $shifts = $this->shifts($branchId, []);
        $existing = $overwrite ? [] : RosterEntry::query()->where('branch_id', $branchId)->whereBetween('date', [$targetFrom, $targetTo])->get()
            ->mapWithKeys(fn (RosterEntry $e) => [$e->employee_id.'|'.$e->date->toDateString() => true])->all();

        $cells = [];
        $skipped = 0;
        for ($i = 0; $i < $targetDays; $i++) {
            $date = $target->addDays($i)->toDateString();
            $from = $source->addDays($i % $length)->toDateString();
            foreach ($pattern[$from] ?? [] as $entry) {
                $employee = $employees[$entry->employee_id] ?? null;
                if ($employee === null || ! self::employedOn($employee, $date) || isset($existing[$entry->employee_id.'|'.$date])
                    || ($entry->kind === 'shift' && ! isset($shifts[$entry->shift_id]))) {
                    $skipped++;

                    continue;
                }
                $cells[] = ['employee_id' => $entry->employee_id, 'date' => $date, 'kind' => $entry->kind, 'shift_id' => $entry->shift_id, 'note' => $entry->note];
            }
        }

        $counts = $this->write($organizationId, $branchId, $cells);

        return ['created' => $counts['created'], 'updated' => $counts['updated'], 'skipped' => $skipped];
    }

    /**
     * @param  list<array{employee_id: string, date: string, kind: ?string, shift_id?: ?string, note?: ?string}>  $cells
     * @return array{changed: int, created: int, updated: int}
     */
    private function write(string $organizationId, string $branchId, array $cells): array
    {
        if ($cells === []) {
            return ['changed' => 0, 'created' => 0, 'updated' => 0];
        }

        try {
            return DB::transaction(function () use ($organizationId, $branchId, $cells) {
                $existing = RosterEntry::query()->whereIn('employee_id', array_unique(array_column($cells, 'employee_id')))
                    ->whereBetween('date', [min(array_column($cells, 'date')), max(array_column($cells, 'date'))])
                    ->lockForUpdate()->get()->keyBy(fn (RosterEntry $e) => $e->employee_id.'|'.$e->date->toDateString());
                $counts = ['changed' => 0, 'created' => 0, 'updated' => 0];
                foreach ($cells as $cell) {
                    /** @var RosterEntry|null $entry */
                    $entry = $existing[$cell['employee_id'].'|'.$cell['date']] ?? null;
                    $old = $entry === null ? [] : self::snapshot($entry);
                    $context = ['employee_id' => $cell['employee_id'], 'date' => $cell['date']];

                    if ($cell['kind'] === null) {
                        if ($entry !== null) {
                            $entry->delete();
                            $counts['changed']++;
                            $counts['updated']++;
                            $this->audit->record('roster.updated', $entry, $old, [], $context);
                        }

                        continue;
                    }

                    $new = [
                        'kind' => $cell['kind'],
                        'shift_id' => $cell['kind'] === 'shift' ? $cell['shift_id'] : null,
                        // No `note` sent: the cell keeps its note.
                        'note' => array_key_exists('note', $cell) ? (filled($cell['note']) ? trim((string) $cell['note']) : null) : $entry?->note,
                    ];
                    if ($old === $new) {
                        continue;
                    }
                    $created = $entry === null;
                    $entry ??= new RosterEntry(['organization_id' => $organizationId, 'employee_id' => $cell['employee_id'], 'date' => $cell['date']]);
                    $entry->fill(['branch_id' => $branchId] + $new)->save();
                    $counts['changed']++;
                    $counts[$created ? 'created' : 'updated']++;
                    $this->audit->record('roster.updated', $entry, $old, $new, $context);
                }

                return $counts;
            });
        } catch (UniqueConstraintViolationException) {
            throw new BusinessRuleViolation('ROSTER_CHANGED', 'Someone else changed the roster at the same time. Reload and try again.', [], 409);
        }
    }

    private function assertBranch(TenantUser $actor, string $branchId): string
    {
        $organizationId = $this->tenant->requireOrganization();
        if (! $this->branches->isActiveBranchOf($branchId, $organizationId) || ! $actor->canAccessBranch($branchId)) {
            throw ValidationException::withMessages(['branch_id' => ['The selected branch does not exist.']]);
        }

        return $organizationId;
    }

    /**
     * Employees of the branch employed at some point from $from to $to, by id.
     *
     * @return Collection<string, Employee>
     */
    private function employees(string $branchId, string $from, string $to): Collection
    {
        return Employee::query()->where('branch_id', $branchId)->where('joined_on', '<=', $to)
            ->where(fn ($q) => $q->whereNull('left_on')->orWhere('left_on', '>=', $from))
            ->get()->keyBy('id');
    }

    /**
     * Active shifts usable at the branch (its own and every branch's), by id.
     *
     * @param  list<string>  $ids  narrow to these
     * @return Collection<string, Shift>
     */
    private function shifts(string $branchId, array $ids): Collection
    {
        return Shift::query()->where('is_active', true)
            ->where(fn ($q) => $q->whereNull('branch_id')->orWhere('branch_id', $branchId))
            ->when($ids !== [], fn ($q) => $q->whereIn('id', array_values(array_unique($ids))))
            ->get()->keyBy('id');
    }

    private static function employedOn(Employee $employee, string $date): bool
    {
        return $employee->joined_on->toDateString() <= $date && ($employee->left_on === null || $employee->left_on->toDateString() >= $date);
    }

    /**
     * @return array{kind: string, shift_id: ?string, note: ?string}
     */
    private static function snapshot(RosterEntry $entry): array
    {
        return ['kind' => $entry->kind, 'shift_id' => $entry->shift_id, 'note' => $entry->note];
    }
}
