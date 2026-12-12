<?php

namespace App\Modules\Users\Presentation\Http\Resources;

use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin User
 */
class UserResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        // A caller limited to some branches sees the memberships and branch roles of those
        // branches only (saving keeps the others: AssignUserAccess).
        $viewer = $request->user();
        $scope = $viewer instanceof User ? $viewer->accessibleBranchIds() : null;
        $inScope = fn (string $branchId): bool => $scope === null || in_array($branchId, $scope, true);

        return [
            'id' => $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'phone' => $this->phone,
            'status' => $this->status->value,
            'is_platform_admin' => $this->is_platform_admin,
            'last_login_at' => $this->last_login_at?->toIso8601String(),
            // G1a: sign-in security (locked_until is null unless the account is locked now).
            'two_factor_enabled' => $this->hasTwoFactorEnabled(),
            'is_locked' => $this->isLocked(),
            'locked_until' => $this->isLocked() ? $this->locked_until->toIso8601String() : null,
            // POS1a: a till PIN is set.
            'pin_set' => $this->hasPin(),
            // BN1: the admin language (set by the user in their profile).
            'locale' => $this->locale,
            'roles' => $this->whenLoaded('roles', fn () => $this->roles->map(fn ($role) => [
                'id' => $role->id,
                'name' => $role->name,
                'system_key' => $role->system_key?->value,
            ])->values()),
            'branch_ids' => $this->whenLoaded('branchMemberships', fn () => $this->branchMemberships->pluck('branch_id')->filter($inScope)->values()),
            // AC1: roles held in one branch only, grouped per branch.
            'branch_roles' => $this->whenLoaded('branchRoles', fn () => $this->branchRoles
                ->filter(fn ($role) => $inScope($role->pivot->branch_id))
                ->groupBy(fn ($role) => $role->pivot->branch_id)
                ->map(fn ($roles, $branchId) => [
                    'branch_id' => $branchId,
                    'role_ids' => $roles->pluck('id')->sort()->values(),
                    'roles' => $roles->sortBy('name')->map(fn ($role) => [
                        'id' => $role->id,
                        'name' => $role->name,
                        'system_key' => $role->system_key?->value,
                    ])->values(),
                ])->sortKeys()->values()),
            // AC1: org-wide grant / deny of single permissions.
            'permission_overrides' => $this->whenLoaded('permissionOverrides', fn () => $this->permissionOverrides
                ->sortBy('permission_name')
                ->map(fn ($override) => ['permission' => $override->permission_name, 'effect' => $override->effect])
                ->values()),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
