<?php

namespace App\Modules\Users\Presentation\Http\Requests;

use App\Modules\Shared\Application\Authorization\PermissionRegistry;
use App\Modules\Users\Infrastructure\Models\PermissionOverride;
use Illuminate\Validation\Rule;

/**
 * AC1: `branch_roles: [{branch_id, role_ids: []}]` and `permission_overrides: [{permission, effect}]`
 * on user create / update. Absent = unchanged; present = replaces the whole set. Ownership of
 * branches and roles is checked by AssignUserAccess; permission names against the code catalog.
 */
trait ValidatesBranchRolesAndOverrides
{
    /**
     * @return array<string, mixed>
     */
    protected function branchRoleAndOverrideRules(): array
    {
        return [
            'branch_roles' => ['sometimes', 'array'],
            'branch_roles.*' => ['array'],
            'branch_roles.*.branch_id' => ['required', 'uuid', 'distinct'],
            'branch_roles.*.role_ids' => ['present', 'array'],
            // No `distinct`: across the nested wildcard it would refuse one role in two branches
            // (duplicates within a branch are dropped by UserData::branchRoleMap).
            'branch_roles.*.role_ids.*' => ['uuid'],
            'permission_overrides' => ['sometimes', 'array'],
            'permission_overrides.*' => ['array'],
            'permission_overrides.*.permission' => ['required', 'string', 'distinct', Rule::in(array_keys(app(PermissionRegistry::class)->all()))],
            'permission_overrides.*.effect' => ['required', Rule::in([PermissionOverride::GRANT, PermissionOverride::DENY])],
        ];
    }
}
