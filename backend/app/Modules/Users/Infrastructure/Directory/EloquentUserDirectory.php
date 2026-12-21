<?php

namespace App\Modules\Users\Infrastructure\Directory;

use App\Modules\Users\Application\Contracts\UserDirectory;
use App\Modules\Users\Domain\Enums\UserStatus;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Support\Collection;

class EloquentUserDirectory implements UserDirectory
{
    public function withPermissionInBranch(string $organizationId, string $permission, string $branchId): Collection
    {
        // AC1: includes holders of a role in that branch and grants; denies leave users out.
        return User::query()->withoutGlobalScope('organization')
            ->where('organization_id', $organizationId)
            ->where('status', UserStatus::Active->value)
            ->mayHoldPermission($permission, $branchId)
            ->with('branchMemberships')
            ->get()
            ->filter(fn (User $user) => $user->mayWorkInBranch($branchId) && $user->hasPermissionInBranch($permission, $branchId))
            ->values();
    }

    public function withPermission(string $organizationId, string $permission): Collection
    {
        // AC1: org-wide holders only (org-wide roles and grants, minus denies) — a role held in one
        // branch does not make anyone a recipient of organization-wide digests.
        return User::query()->withoutGlobalScope('organization')
            ->where('organization_id', $organizationId)
            ->where('status', UserStatus::Active->value)
            ->mayHoldPermission($permission)
            ->get()
            ->filter(fn (User $user) => isset($user->permissionNamesFor(null)[$permission]))
            ->values();
    }

    public function active(string $organizationId, array $userIds): Collection
    {
        if ($userIds === []) {
            return collect();
        }

        return User::query()->withoutGlobalScope('organization')
            ->where('organization_id', $organizationId)
            ->where('status', UserStatus::Active->value)
            ->whereKey(array_values(array_unique($userIds)))
            ->get()
            ->values();
    }

    public function names(string $organizationId, array $userIds): array
    {
        if ($userIds === []) {
            return [];
        }

        return User::query()->withoutGlobalScope('organization')
            ->where('organization_id', $organizationId)
            ->whereKey(array_values(array_unique($userIds)))
            ->pluck('name', 'id')
            ->all();
    }

    public function isOrganizationAdmin(string $organizationId, string $userId): bool
    {
        $user = User::query()->withoutGlobalScope('organization')
            ->where('organization_id', $organizationId)
            ->find($userId);

        return $user !== null && $user->roles()->where('system_key', SystemRole::OrganizationAdmin->value)->exists();
    }
}
