<?php

namespace App\Modules\Users\Application\Services;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * Nobody can hand out more power than they hold: an actor may only grant
 * permissions (directly on a role, by assigning roles to a user, or as a per-user override)
 * that the actor has. Platform admins and system processes (no actor) are exempt.
 *
 * AC1: "what the actor has" is the actor's org-wide set (org-wide roles + overrides) — a
 * permission held only through a branch role is not enough, except for assigning a role in that
 * same branch, which is checked against the actor's set in that branch.
 *
 * AP-02: every refusal carries `details.reason` (`permissions`, `branches`, `branch_roles`,
 * `platform_admin`) so the app can say which rule refused it in the user's language.
 */
class PrivilegeEscalationGuard
{
    /**
     * @param  list<string>  $permissions
     */
    public function assertCanGrantPermissions(?User $actor, array $permissions): void
    {
        if ($actor === null || $actor->isPlatformAdmin()) {
            return;
        }

        $this->assertSubset($permissions, $actor->permissionNamesFor(null));
    }

    /**
     * An actor may only edit users who are not more powerful than the actor
     * (otherwise e.g. resetting an admin's password would hand over the admin account).
     * AC1: the target's power is everything they could hold in any branch (maxPermissionNames).
     */
    public function assertCanManageUser(?User $actor, User $target): void
    {
        if ($actor === null || $actor->isPlatformAdmin() || $actor->is($target)) {
            return;
        }

        if ($target->isPlatformAdmin()) {
            throw new BusinessRuleViolation('PRIVILEGE_ESCALATION', 'Platform administrators can only be managed by platform administrators.', ['reason' => 'platform_admin']);
        }

        $this->assertCanGrantPermissions($actor, array_keys($target->maxPermissionNames()));
    }

    /**
     * @param  list<string>  $roleIds
     */
    public function assertCanAssignRoles(?User $actor, array $roleIds): void
    {
        if ($actor === null || $actor->isPlatformAdmin() || $roleIds === []) {
            return;
        }

        $this->assertCanGrantPermissions($actor, $this->rolePermissions($roleIds));
    }

    /**
     * A membership can only be given in a branch the actor can access (otherwise an actor could
     * widen their own or someone else's reach). Memberships elsewhere are kept on save
     * (AssignUserAccess replaces inside the actor's branches only).
     *
     * @param  list<string>  $branchIds
     */
    public function assertCanAssignBranches(?User $actor, array $branchIds): void
    {
        if ($actor === null || $actor->isPlatformAdmin()) {
            return;
        }

        $outside = array_values(array_filter(array_map('strval', $branchIds), fn (string $branchId) => ! $actor->canAccessBranch($branchId)));
        if ($outside !== []) {
            throw new BusinessRuleViolation('PRIVILEGE_ESCALATION', 'You cannot assign branches you cannot access.', ['reason' => 'branches', 'branch_ids' => $outside]);
        }
    }

    /**
     * AC1: a role in branch B needs access to B and every permission of the role in B.
     *
     * @param  array<string, list<string>>  $branchRoles  branch id => role ids
     */
    public function assertCanAssignBranchRoles(?User $actor, array $branchRoles): void
    {
        if ($actor === null || $actor->isPlatformAdmin()) {
            return;
        }

        foreach ($branchRoles as $branchId => $roleIds) {
            $branchId = (string) $branchId;
            if ($roleIds === []) {
                continue;
            }
            if (! $actor->canAccessBranch($branchId)) {
                throw new BusinessRuleViolation('PRIVILEGE_ESCALATION', 'You cannot assign roles in a branch you cannot access.', ['reason' => 'branch_roles', 'branch_id' => $branchId]);
            }

            $this->assertSubset($this->rolePermissions($roleIds), $actor->permissionNamesFor($branchId), ['branch_id' => $branchId]);
        }
    }

    /**
     * AC1: granting, blocking or lifting an override of P needs P org-wide.
     *
     * @param  array<string, string>  $before  permission => grant|deny
     * @param  array<string, string>  $after
     */
    public function assertCanChangeOverrides(?User $actor, array $before, array $after): void
    {
        $changed = array_keys(array_filter(
            $before + $after,
            fn ($_, $permission) => ($before[$permission] ?? null) !== ($after[$permission] ?? null),
            ARRAY_FILTER_USE_BOTH,
        ));

        $this->assertCanGrantPermissions($actor, array_map('strval', $changed));
    }

    /**
     * @param  list<string>  $roleIds
     * @return list<string>
     */
    private function rolePermissions(array $roleIds): array
    {
        return DB::table('permission_role')
            ->whereIn('role_id', $roleIds)
            ->distinct()
            ->pluck('permission_name')
            ->all();
    }

    /**
     * @param  list<string>  $permissions
     * @param  array<string, true>  $held
     * @param  array<string, mixed>  $details
     */
    private function assertSubset(array $permissions, array $held, array $details = []): void
    {
        $missing = array_values(array_diff(array_unique($permissions), array_keys($held)));
        sort($missing);

        if ($missing !== []) {
            throw new BusinessRuleViolation(
                'PRIVILEGE_ESCALATION',
                'You cannot grant permissions you do not have yourself.',
                ['reason' => 'permissions', 'permissions' => $missing] + $details,
            );
        }
    }
}
