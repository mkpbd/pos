<?php

namespace App\Modules\Users\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\PermissionOverride;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Replaces a user's roles, branch memberships, branch roles (AC1) and permission overrides (AC1)
 * after checking that every referenced role and branch belongs to the user's organization.
 * Runs inside the caller's transaction.
 *
 * Branch roles and memberships stay consistent: removing a membership removes that branch's
 * roles; holding a role in a branch makes the user a member of it.
 *
 * With `$withinBranchIds` (the actor's branches), memberships and branch roles are replaced inside
 * those branches only: the ones elsewhere, which the actor cannot see, are kept, and requested
 * ones elsewhere are ignored (the escalation guard refuses them first).
 */
class AssignUserAccess
{
    public function __construct(private readonly BranchDirectory $branches) {}

    /**
     * @param  list<string>|null  $roleIds  NULL = leave unchanged
     * @param  list<string>|null  $branchIds  NULL = leave unchanged
     * @param  array<string, list<string>>|null  $branchRoles  branch id => role ids; NULL = leave unchanged
     * @param  array<string, string>|null  $overrides  permission name => grant|deny; NULL = leave unchanged
     * @param  list<string>|null  $withinBranchIds  NULL = every branch
     */
    public function __invoke(
        User $user,
        ?array $roleIds,
        ?array $branchIds,
        ?array $branchRoles = null,
        ?array $overrides = null,
        ?string $actorId = null,
        ?array $withinBranchIds = null,
    ): void {
        $organizationId = (string) $user->organization_id;

        if ($roleIds !== null) {
            $roleIds = array_values(array_unique($roleIds));
            $this->assertRolesOwned($organizationId, $roleIds, 'role_ids');

            $user->roles()->sync($roleIds);
        }

        if ($branchIds !== null) {
            $branchIds = array_values(array_unique($branchIds));
            $this->assertBranchesOwned($organizationId, $branchIds, 'branch_ids');
            $this->replaceMemberships($user, $branchIds, $withinBranchIds);
        }

        if ($branchRoles !== null) {
            $this->replaceBranchRoles($user, $organizationId, $branchRoles, $withinBranchIds);
        }

        if ($overrides !== null) {
            $this->replaceOverrides($user, $overrides, $actorId);
        }

        if ($roleIds !== null || $branchRoles !== null || $overrides !== null) {
            $this->assertNoDenyOnAdmin($user);
        }

        $user->flushAccessCache();
    }

    /**
     * AC1: an Organization Admin cannot have permissions blocked — keeps the "at least one
     * active admin" guarantee meaningful.
     */
    private function assertNoDenyOnAdmin(User $user): void
    {
        $hasDeny = DB::table('permission_user')->where('user_id', $user->id)->where('effect', PermissionOverride::DENY)->exists();
        if (! $hasDeny) {
            return;
        }

        $admin = SystemRole::OrganizationAdmin->value;
        if ($user->roles()->where('roles.system_key', $admin)->exists() || $user->branchRoles()->where('roles.system_key', $admin)->exists()) {
            throw new BusinessRuleViolation('OVERRIDE_NOT_ALLOWED', 'Permissions cannot be blocked for an Organization Admin.');
        }
    }

    /**
     * @param  list<string>  $branchIds
     * @param  list<string>|null  $within
     */
    private function replaceMemberships(User $user, array $branchIds, ?array $within): void
    {
        $memberships = $user->branchMemberships();
        if ($within !== null) {
            $branchIds = array_values(array_intersect($branchIds, $within));
            $memberships->whereIn('branch_id', $within);
        }
        $memberships->delete();

        $kept = $user->branchMemberships()->pluck('branch_id')->all();
        $user->branchMemberships()->createMany(array_map(fn (string $branchId) => ['branch_id' => $branchId], $branchIds));
        DB::table('branch_role_user')->where('user_id', $user->id)->whereNotIn('branch_id', [...$kept, ...$branchIds])->delete();
    }

    /**
     * @param  array<string, list<string>>  $branchRoles
     * @param  list<string>|null  $within
     */
    private function replaceBranchRoles(User $user, string $organizationId, array $branchRoles, ?array $within): void
    {
        $branchRoles = array_filter(array_map(fn (array $ids) => array_values(array_unique($ids)), $branchRoles));
        if ($within !== null) {
            $branchRoles = array_intersect_key($branchRoles, array_flip($within));
        }
        $this->assertBranchesOwned($organizationId, array_keys($branchRoles), 'branch_roles');
        $this->assertRolesOwned($organizationId, array_values(array_unique(array_merge([], ...array_values($branchRoles)))), 'branch_roles');

        DB::table('branch_role_user')->where('user_id', $user->id)
            ->when($within !== null, fn ($q) => $q->whereIn('branch_id', $within))
            ->delete();
        $rows = [];
        foreach ($branchRoles as $branchId => $roleIds) {
            foreach ($roleIds as $roleId) {
                $rows[] = ['user_id' => $user->id, 'branch_id' => (string) $branchId, 'role_id' => $roleId];
            }
        }
        DB::table('branch_role_user')->insert($rows);

        // A role in a branch makes the user a member of that branch.
        $missing = array_diff(array_map('strval', array_keys($branchRoles)), $user->branchMemberships()->pluck('branch_id')->all());
        $user->branchMemberships()->createMany(array_map(fn (string $branchId) => ['branch_id' => $branchId], array_values($missing)));
    }

    /**
     * @param  array<string, string>  $overrides
     */
    private function replaceOverrides(User $user, array $overrides, ?string $actorId): void
    {
        $existing = DB::table('permission_user')->where('user_id', $user->id)->pluck('effect', 'permission_name')->all();

        $removed = array_keys(array_diff_key($existing, $overrides));
        if ($removed !== []) {
            DB::table('permission_user')->where('user_id', $user->id)->whereIn('permission_name', $removed)->delete();
        }

        $now = now();
        foreach ($overrides as $permission => $effect) {
            $permission = (string) $permission;
            if (! isset($existing[$permission])) {
                DB::table('permission_user')->insert([
                    'user_id' => $user->id, 'permission_name' => $permission, 'effect' => $effect,
                    'created_by' => $actorId, 'created_at' => $now, 'updated_at' => $now,
                ]);
            } elseif ($existing[$permission] !== $effect) {
                DB::table('permission_user')->where('user_id', $user->id)->where('permission_name', $permission)
                    ->update(['effect' => $effect, 'updated_at' => $now]);
            }
        }
    }

    /**
     * @param  list<string>  $roleIds
     */
    private function assertRolesOwned(string $organizationId, array $roleIds, string $field): void
    {
        if ($roleIds === []) {
            return;
        }

        $owned = Role::query()->withoutGlobalScope('organization')
            ->where('organization_id', $organizationId)->whereKey($roleIds)->count();

        if ($owned !== count($roleIds)) {
            throw ValidationException::withMessages([$field => ['One or more roles do not exist.']]);
        }
    }

    /**
     * @param  list<string>  $branchIds
     */
    private function assertBranchesOwned(string $organizationId, array $branchIds, string $field): void
    {
        $branchIds = array_map('strval', $branchIds);
        if (count($this->branches->filterOwned($branchIds, $organizationId)) !== count($branchIds)) {
            throw ValidationException::withMessages([$field => ['One or more branches do not exist.']]);
        }
    }
}
