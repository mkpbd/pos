<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Infrastructure\Models\RosterEntry;
use App\Modules\Hr\Infrastructure\Models\Shift;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * HR3a: create, change and delete duty shifts. The code is unique in the organization (stored
 * upper-case); the break must be shorter than the shift. A shift used on the roster cannot move
 * to another branch or be deleted — switch it off instead (it stays on the days it was given).
 */
class ManageShifts
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{name: string, code: string, starts_at: string, ends_at: string, break_minutes?: int, color?: ?string, branch_id?: ?string, is_active?: bool}  $data
     */
    public function save(TenantUser $actor, array $data, ?Shift $shift = null): Shift
    {
        $organizationId = $this->tenant->requireOrganization();
        $branchId = array_key_exists('branch_id', $data) ? ($data['branch_id'] ?: null) : $shift?->branch_id;
        if ($branchId !== null && (! $this->branches->isActiveBranchOf($branchId, $organizationId) || ! $actor->canAccessBranch($branchId))) {
            throw ValidationException::withMessages(['branch_id' => ['The selected branch does not exist.']]);
        }
        $start = $data['starts_at'];
        $end = $data['ends_at'];
        if ($start === $end) {
            throw ValidationException::withMessages(['ends_at' => ['The shift must end at a different time than it starts.']]);
        }
        $break = (int) ($data['break_minutes'] ?? $shift->break_minutes ?? 0);
        if ($break >= Shift::span($start, $end)) {
            throw ValidationException::withMessages(['break_minutes' => ['The break must be shorter than the shift.']]);
        }
        $code = mb_strtoupper(trim($data['code']));

        return DB::transaction(function () use ($organizationId, $data, $shift, $branchId, $start, $end, $break, $code) {
            $taken = Shift::query()->where('code', $code)->when($shift, fn ($q) => $q->whereKeyNot($shift->id))->lockForUpdate()->exists();
            if ($taken) {
                throw ValidationException::withMessages(['code' => ['Another shift already uses this code.']]);
            }
            if ($shift !== null && $branchId !== $shift->branch_id && $branchId !== null
                && RosterEntry::query()->where('shift_id', $shift->id)->where('branch_id', '<>', $branchId)->exists()) {
                throw ValidationException::withMessages(['branch_id' => ['This shift is on the roster of another branch, so it cannot be limited to this branch.']]);
            }

            $before = $shift === null ? [] : self::snapshot($shift);
            $shift ??= new Shift(['organization_id' => $organizationId]);
            $shift->fill([
                'branch_id' => $branchId,
                'name' => trim($data['name']),
                'code' => $code,
                'starts_at' => $start,
                'ends_at' => $end,
                'break_minutes' => $break,
                'color' => array_key_exists('color', $data) ? ($data['color'] ?: null) : $shift->color,
                'is_active' => (bool) ($data['is_active'] ?? $shift->is_active ?? true),
            ]);
            [$old, $new] = Changes::between($before, self::snapshot($shift));
            if ($shift->exists && $new === []) {
                return $shift;
            }
            $created = ! $shift->exists;
            $shift->save();
            $this->audit->record($created ? 'shift.created' : 'shift.updated', $shift, $old, $new);

            return $shift;
        });
    }

    public function delete(Shift $shift): void
    {
        DB::transaction(function () use ($shift) {
            Shift::query()->whereKey($shift->id)->lockForUpdate()->first();
            if (RosterEntry::query()->where('shift_id', $shift->id)->exists()) {
                throw new BusinessRuleViolation('SHIFT_IN_USE', 'This shift is on the duty roster. Switch it off instead of deleting it.', [], 409);
            }
            $shift->delete();
            $this->audit->record('shift.deleted', $shift, old: self::snapshot($shift));
        });
    }

    /**
     * @return array<string, mixed>
     */
    private static function snapshot(Shift $shift): array
    {
        return [
            'branch_id' => $shift->branch_id,
            'name' => $shift->name,
            'code' => $shift->code,
            'starts_at' => substr((string) $shift->starts_at, 0, 5),
            'ends_at' => substr((string) $shift->ends_at, 0, 5),
            'break_minutes' => (int) $shift->break_minutes,
            'color' => $shift->color,
            'is_active' => (bool) $shift->is_active,
        ];
    }
}
