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
            'branch_ids' => $this->whenLoaded('branchMemberships', fn () => $this->branchMemberships->pluck('branch_id')->values()),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
