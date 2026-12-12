<?php

namespace App\Modules\Users\Infrastructure\Models;

use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use App\Modules\Users\Domain\Enums\UserStatus;
use App\Modules\Users\Infrastructure\Database\Factories\UserFactory;
use Illuminate\Contracts\Translation\HasLocalePreference;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Attributes\UseFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\HasApiTokens;

/**
 * @property string $id
 * @property ?string $organization_id
 * @property string $name
 * @property string $email
 * @property ?string $phone
 * @property bool $is_platform_admin
 * @property UserStatus $status
 * @property ?Carbon $last_login_at
 * @property ?string $two_factor_secret
 * @property ?Carbon $two_factor_confirmed_at
 * @property ?list<string> $two_factor_recovery_codes
 * @property ?int $two_factor_last_step
 * @property int $failed_login_count
 * @property ?Carbon $locked_until
 * @property ?string $pin_hash
 * @property ?Carbon $pin_set_at
 * @property int $pin_failed_count
 * @property ?Carbon $pin_locked_until
 * @property string $locale BN1: admin language, `en` | `bn`
 */
#[UseFactory(UserFactory::class)]
#[Fillable(['organization_id', 'name', 'email', 'phone', 'password', 'status'])]
#[Hidden(['password', 'remember_token', 'two_factor_secret', 'two_factor_recovery_codes', 'two_factor_last_step', 'pin_hash'])]
class User extends Authenticatable implements HasLocalePreference, TenantUser
{
    /** @use HasFactory<UserFactory> */
    use BelongsToOrganization, HasApiTokens, HasFactory, HasUuids, Notifiable, TracksAuthor;

    protected $attributes = [
        'status' => 'active',
        'is_platform_admin' => false,
        'locale' => 'en',
    ];

    /**
     * Effective permission sets, keyed by branch id ('' = org-wide, '*' = every branch).
     *
     * @var array<string, array<string, true>>
     */
    private array $permissionSets = [];

    private ?bool $hasBranchRolesCache = null;

    /** @var list<string>|null */
    private ?array $branchIdCache = null;

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'last_login_at' => 'datetime',
            'password' => 'hashed',
            'is_platform_admin' => 'boolean',
            'status' => UserStatus::class,
            // G1a: two-factor sign-in and lockout.
            'two_factor_secret' => 'encrypted',
            'two_factor_confirmed_at' => 'datetime',
            'two_factor_recovery_codes' => 'encrypted:array',
            'two_factor_last_step' => 'integer',
            'failed_login_count' => 'integer',
            'locked_until' => 'datetime',
            // POS1a: till PIN (hashed) and its own lockout.
            'pin_set_at' => 'datetime',
            'pin_failed_count' => 'integer',
            'pin_locked_until' => 'datetime',
        ];
    }

    /**
     * BN4: mail and database notifications to this user are written in their admin language
     * (Laravel switches the locale per recipient, also for queued notifications).
     */
    public function preferredLocale(): string
    {
        // getAttributes(): a user loaded without the column (strict models) reads in English.
        return $this->getAttributes()['locale'] ?? 'en';
    }

    /** Two-factor sign-in is on once the first authenticator code was confirmed. */
    public function hasTwoFactorEnabled(): bool
    {
        return $this->two_factor_confirmed_at !== null && ($this->getAttributes()['two_factor_secret'] ?? null) !== null;
    }

    /** POS1a: a till PIN is set (sign-in at a till, screen unlock, manager approvals). */
    public function hasPin(): bool
    {
        return ($this->getAttributes()['pin_hash'] ?? null) !== null;
    }

    public function isLocked(): bool
    {
        return $this->locked_until !== null && $this->locked_until->isFuture();
    }

    /**
     * @return BelongsToMany<Role, $this>
     */
    public function roles(): BelongsToMany
    {
        return $this->belongsToMany(Role::class);
    }

    /**
     * AC1: roles held in one branch only (pivot `branch_id`).
     *
     * @return BelongsToMany<Role, $this>
     */
    public function branchRoles(): BelongsToMany
    {
        return $this->belongsToMany(Role::class, 'branch_role_user')->withPivot('branch_id');
    }

    /**
     * AC1: org-wide grant / deny overrides.
     *
     * @return HasMany<PermissionOverride, $this>
     */
    public function permissionOverrides(): HasMany
    {
        return $this->hasMany(PermissionOverride::class);
    }

    /**
     * @return HasMany<BranchMembership, $this>
     */
    public function branchMemberships(): HasMany
    {
        return $this->hasMany(BranchMembership::class);
    }

    public function organizationId(): ?string
    {
        return $this->organization_id;
    }

    public function isPlatformAdmin(): bool
    {
        return $this->is_platform_admin;
    }

    public function isActive(): bool
    {
        return $this->status === UserStatus::Active;
    }

    /**
     * AC1: checked against the request's active branch (TenantContext); with no active branch,
     * the org-wide set only.
     */
    public function hasPermission(string $permission): bool
    {
        return $this->isPlatformAdmin() || isset($this->permissionNames()[$permission]);
    }

    /** AC1: for a branch that is not necessarily the active one (approvals at a till, notifications). */
    public function hasPermissionInBranch(string $permission, string $branchId): bool
    {
        return $this->isPlatformAdmin() || isset($this->permissionNamesFor($branchId)[$permission]);
    }

    /**
     * Effective permissions in the request's active branch (org-wide when none is active).
     *
     * @return array<string, true>
     */
    public function permissionNames(): array
    {
        return $this->permissionNamesFor(app(TenantContext::class)->branchId());
    }

    /**
     * AC1: effective permissions = (org-wide roles ∪ roles held in the branch ∪ grants) − denies.
     * `branches.access_all` only counts from an org-wide role or a grant, never from a branch role.
     * Overrides of permissions no longer in the catalog are ignored. Memoised per branch.
     *
     * @param  ?string  $branchId  NULL = org-wide only
     * @return array<string, true>
     */
    public function permissionNamesFor(?string $branchId): array
    {
        return $this->permissionSets[$branchId ?? ''] ??= $this->loadPermissions($branchId, false);
    }

    /**
     * AC1: everything the user could hold anywhere — org-wide roles ∪ roles of every branch ∪ grants
     * (denies are NOT subtracted). Used by the escalation guard ("never edit someone more powerful")
     * and the `admins` two-factor policy.
     *
     * @return array<string, true>
     */
    public function maxPermissionNames(): array
    {
        return $this->permissionSets['*'] ??= $this->loadPermissions(null, true);
    }

    /** AC1: the user holds at least one role in a specific branch. */
    public function hasBranchRoles(): bool
    {
        return $this->hasBranchRolesCache ??= DB::table('branch_role_user')->where('user_id', $this->getKey())->exists();
    }

    /**
     * @return array<string, true>
     */
    private function loadPermissions(?string $branchId, bool $everyBranch): array
    {
        $userId = $this->getKey();
        $rows = DB::table('permission_role')
            ->join('role_user', 'role_user.role_id', '=', 'permission_role.role_id')
            ->where('role_user.user_id', $userId)
            ->select('permission_role.permission_name as name', DB::raw("'role' as source"));

        if ($branchId !== null || $everyBranch) {
            $rows->unionAll(DB::table('permission_role')
                ->join('branch_role_user', 'branch_role_user.role_id', '=', 'permission_role.role_id')
                ->where('branch_role_user.user_id', $userId)
                ->when(! $everyBranch, fn ($q) => $q->where('branch_role_user.branch_id', $branchId))
                ->select('permission_role.permission_name as name', DB::raw("'branch' as source")));
        }

        $rows->unionAll(DB::table('permission_user')
            ->join('permissions', 'permissions.name', '=', 'permission_user.permission_name')
            ->where('permission_user.user_id', $userId)
            ->select('permission_user.permission_name as name', 'permission_user.effect as source'));

        $granted = [];
        $denied = [];
        foreach ($rows->get() as $row) {
            if ($row->source === 'deny') {
                $denied[$row->name] = true;
            } elseif ($row->source !== 'branch' || $row->name !== 'branches.access_all') {
                $granted[$row->name] = true;
            }
        }

        return $everyBranch ? $granted : array_diff_key($granted, $denied);
    }

    /**
     * Branch ids assigned to the user (membership), regardless of access_all.
     *
     * @return list<string>
     */
    public function assignedBranchIds(): array
    {
        return $this->branchIdCache ??= ($this->relationLoaded('branchMemberships')
            ? $this->branchMemberships->pluck('branch_id')->all()
            : $this->branchMemberships()->pluck('branch_id')->all());
    }

    /**
     * Branches the user may work in, or NULL for every branch (org-wide `branches.access_all`).
     *
     * AC1: a user holding any branch role works one branch at a time — with an active branch,
     * only that branch is accessible, so lists and reports never show another branch's data under
     * a permission that came from this branch's role. Without an active branch the permissions are
     * org-wide only and the assigned branches apply as before.
     */
    public function accessibleBranchIds(): ?array
    {
        $active = app(TenantContext::class)->branchId();
        if ($active !== null && ! $this->isPlatformAdmin() && $this->hasBranchRoles()) {
            return [$active];
        }

        return $this->workableBranchIds();
    }

    /**
     * Every branch the user may select (assigned, or NULL = all), ignoring the active-branch
     * narrowing of accessibleBranchIds(): the branch switcher and checks for other users.
     *
     * @return list<string>|null
     */
    public function workableBranchIds(): ?array
    {
        return $this->isPlatformAdmin() || isset($this->permissionNamesFor(null)['branches.access_all'])
            ? null
            : $this->assignedBranchIds();
    }

    public function canAccessBranch(string $branchId): bool
    {
        $ids = $this->accessibleBranchIds();

        return $ids === null || in_array($branchId, $ids, true);
    }

    /** AC1: may work in the branch at all (not narrowed to the request's active branch). */
    public function mayWorkInBranch(string $branchId): bool
    {
        $ids = $this->workableBranchIds();

        return $ids === null || in_array($branchId, $ids, true);
    }

    /**
     * AC1: users who may hold the permission — through an org-wide role, a role in the branch
     * (when given) or a grant. A prefilter only: confirm with hasPermissionInBranch(), which
     * also applies denies and the catalog.
     *
     * @param  Builder<User>  $query
     */
    public function scopeMayHoldPermission(Builder $query, string $permission, ?string $branchId = null): void
    {
        $query->where(fn (Builder $q) => $q
            ->whereHas('roles.permissions', fn (Builder $p) => $p->where('name', $permission))
            ->when($branchId !== null, fn (Builder $q) => $q->orWhereExists(fn ($sub) => $sub
                ->from('branch_role_user')
                ->join('permission_role', 'permission_role.role_id', '=', 'branch_role_user.role_id')
                ->whereColumn('branch_role_user.user_id', 'users.id')
                ->where('branch_role_user.branch_id', $branchId)
                ->where('permission_role.permission_name', $permission)))
            ->orWhereExists(fn ($sub) => $sub
                ->from('permission_user')
                ->whereColumn('permission_user.user_id', 'users.id')
                ->where('permission_user.permission_name', $permission)
                ->where('permission_user.effect', PermissionOverride::GRANT)));
    }

    /**
     * Users the viewer may see and manage on the users screens. With access to every branch
     * (accessibleBranchIds() === null) that is the whole organization; otherwise the members
     * (branch_user) of at least one of the viewer's accessible branches, plus the viewer. Users
     * without such a membership stay hidden, also admins with access to every branch; a member
     * is shown whatever their power (the escalation guard still refuses editing them).
     *
     * @param  Builder<User>  $query
     */
    public function scopeVisibleTo(Builder $query, User $viewer): void
    {
        $branchIds = $viewer->accessibleBranchIds();
        if ($branchIds === null) {
            return;
        }

        $query->where(fn (Builder $q) => $q
            ->whereKey($viewer->getKey())
            ->orWhereHas('branchMemberships', fn (Builder $m) => $m->whereIn('branch_user.branch_id', $branchIds)));
    }

    /**
     * Call after changing roles or branch assignments of an already-loaded user.
     */
    public function flushAccessCache(): void
    {
        $this->permissionSets = [];
        $this->hasBranchRolesCache = null;
        $this->branchIdCache = null;
        $this->unsetRelation('branchMemberships');
        $this->unsetRelation('roles');
        $this->unsetRelation('branchRoles');
        $this->unsetRelation('permissionOverrides');
    }
}
