<?php

namespace App\Modules\Users\Presentation\Http\Controllers;

use App\Modules\Authentication\Application\Actions\AdministerSignIn;
use App\Modules\Authentication\Application\Actions\ManagePin;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Users\Application\Actions\CreateUser;
use App\Modules\Users\Application\Actions\UpdateUser;
use App\Modules\Users\Application\DTOs\UserData;
use App\Modules\Users\Domain\Enums\UserStatus;
use App\Modules\Users\Infrastructure\Models\User;
use App\Modules\Users\Presentation\Http\Exports\UsersExport;
use App\Modules\Users\Presentation\Http\Requests\StoreUserRequest;
use App\Modules\Users\Presentation\Http\Requests\UpdateUserRequest;
use App\Modules\Users\Presentation\Http\Resources\UserResource;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class UserController
{
    /** Relations UserResource shows. */
    private const ACCESS = ['roles', 'branchMemberships', 'branchRoles', 'permissionOverrides'];

    /**
     * List users
     *
     * Filters: `status`, `role_id`, `branch_id`; `search` matches name and email.
     * A caller limited to some branches sees only the members of those branches, plus themself
     * (User::scopeVisibleTo); the filters and the total stay inside that scope.
     */
    public function index(Request $request, ListExporter $exports): Response
    {
        $request->validate([
            'status' => ['sometimes', Rule::enum(UserStatus::class)],
            'role_id' => ['sometimes', 'uuid'],
            'branch_id' => ['sometimes', 'uuid'],
        ]);
        $actor = $this->actor($request);
        $scope = $actor->accessibleBranchIds();

        $query = User::query()
            ->visibleTo($actor)
            ->with(self::ACCESS)
            ->when($request->query('status'), fn (Builder $q, string $status) => $q->where('status', $status))
            ->when($request->query('role_id'), fn (Builder $q, string $roleId) => $q->where(fn (Builder $w) => $w
                ->whereHas('roles', fn (Builder $r) => $r->whereKey($roleId))
                // AC1: also users holding the role in a branch (one of the caller's branches).
                ->orWhereHas('branchRoles', fn (Builder $r) => $r->whereKey($roleId)
                    ->when($scope !== null, fn (Builder $r) => $r->whereIn('branch_role_user.branch_id', $scope)))))
            // A branch outside the caller's scope matches nobody.
            ->when($request->query('branch_id'), fn (Builder $q, string $branchId) => $q->whereHas('branchMemberships', fn (Builder $b) => $b
                ->where('branch_user.branch_id', $branchId)
                ->when($scope !== null, fn (Builder $b) => $b->whereIn('branch_user.branch_id', $scope))));

        ListQuery::apply($query, $request, sortable: ['name', 'email', 'created_at', 'last_login_at'], searchable: ['name', 'email'], defaultSort: 'name');
        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, UsersExport::class, RowSource::fromQuery($query, fn (Collection $users) => $users->map(fn (User $u) => new UserResource($u))));
        }

        return ApiResponse::paginated($query->paginate(ListQuery::perPage($request)), UserResource::class);
    }

    public function store(StoreUserRequest $request, CreateUser $createUser): JsonResponse
    {
        $user = $createUser(UserData::fromArray($request->validated()), $this->actor($request));

        return ApiResponse::created(new UserResource($user->load(self::ACCESS)));
    }

    public function show(Request $request, User $user): JsonResponse
    {
        $this->assertVisible($request, $user);

        return ApiResponse::success(new UserResource($user->load(self::ACCESS)));
    }

    public function update(UpdateUserRequest $request, User $user, UpdateUser $updateUser): JsonResponse
    {
        $actor = $this->assertVisible($request, $user);
        $user = $updateUser($user, $request->validated(), $actor);

        return ApiResponse::success(new UserResource($user->load(self::ACCESS)));
    }

    /**
     * Unlock a user
     *
     * G1a: clears a sign-in lockout (after many failed sign-ins) and the failure count. Not on
     * more powerful users (`PRIVILEGE_ESCALATION`).
     */
    public function unlock(Request $request, User $user, AdministerSignIn $administer): JsonResponse
    {
        $actor = $this->assertVisible($request, $user);

        return ApiResponse::success(new UserResource($administer->unlock($user, $actor)->load(self::ACCESS)));
    }

    /**
     * Reset a user's two-factor sign-in
     *
     * G1a: for a lost phone — removes the user's authenticator and recovery codes (they are
     * e-mailed). Not on yourself (`CANNOT_RESET_OWN_TWO_FACTOR`), not on more powerful users
     * (`PRIVILEGE_ESCALATION`).
     */
    public function resetTwoFactor(Request $request, User $user, AdministerSignIn $administer): JsonResponse
    {
        $actor = $this->assertVisible($request, $user);

        return ApiResponse::success(new UserResource($administer->resetTwoFactor($user, $actor)->load(self::ACCESS)));
    }

    /**
     * Clear a user's till PIN
     *
     * POS1a: for a forgotten or shared PIN — the user sets a new one on their profile. Not on
     * more powerful users (`PRIVILEGE_ESCALATION`).
     */
    public function clearPin(Request $request, User $user, ManagePin $pins): JsonResponse
    {
        $actor = $this->assertVisible($request, $user);
        $pins->clearByAdministrator($user, $actor);

        return ApiResponse::noContent();
    }

    /**
     * Users outside the caller's branches are reported as missing, like other branch-scoped
     * records — before any other check (escalation guard, own-account rules).
     */
    private function assertVisible(Request $request, User $user): User
    {
        $actor = $this->actor($request);
        if (! User::query()->visibleTo($actor)->whereKey($user->getKey())->exists()) {
            throw new NotFoundHttpException;
        }

        return $actor;
    }

    private function actor(Request $request): User
    {
        /** @var User $actor */
        $actor = $request->user();

        return $actor;
    }
}
