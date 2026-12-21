<?php

namespace App\Modules\Users\Application\Contracts;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Notifications\RoutesNotifications;
use Illuminate\Support\Collection;

/**
 * Finds people to notify or to name on documents, without other modules querying
 * users, roles or memberships.
 */
interface UserDirectory
{
    /**
     * Active users of the organization holding the permission in the branch (org-wide roles,
     * roles held in that branch, grants; minus denies — AC1) who may work in the branch.
     *
     * @return Collection<int, Authenticatable&RoutesNotifications>
     */
    public function withPermissionInBranch(string $organizationId, string $permission, string $branchId): Collection;

    /**
     * Active users of the organization holding the permission org-wide (org-wide roles and grants,
     * minus denies; a role held in one branch does not count — AC1).
     *
     * @return Collection<int, Authenticatable&RoutesNotifications>
     */
    public function withPermission(string $organizationId, string $permission): Collection;

    /**
     * The given users when they are active users of the organization (SC2: notify a requester).
     *
     * @param  list<string>  $userIds
     * @return Collection<int, Authenticatable&RoutesNotifications>
     */
    public function active(string $organizationId, array $userIds): Collection;

    /**
     * Display names keyed by user id (users of other organizations are left out).
     *
     * @param  list<string>  $userIds
     * @return array<string, string>
     */
    public function names(string $organizationId, array $userIds): array;

    /**
     * Whether the user holds the Organization Admin role in the organization (HR-01: the one
     * approver who may approve their own leave).
     */
    public function isOrganizationAdmin(string $organizationId, string $userId): bool;
}
