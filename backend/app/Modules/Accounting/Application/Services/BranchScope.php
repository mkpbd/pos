<?php

namespace App\Modules\Accounting\Application\Services;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Shared\Application\Contracts\TenantUser;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * ACC1: which journal lines a reader may see — the requested branch (it must belong to the
 * organization and be accessible), else the user's accessible branches. null = the whole
 * organization, including lines without a branch (manual / opening journals).
 */
class BranchScope
{
    public function __construct(private readonly BranchDirectory $branches) {}

    /**
     * @return list<string>|null
     */
    public function resolve(TenantUser $user, string $organizationId, ?string $branchId): ?array
    {
        if ($branchId !== null && $branchId !== '') {
            if ($this->branches->filterOwned([$branchId], $organizationId) === []) {
                throw ValidationException::withMessages(['branch_id' => ['The selected branch is invalid.']]);
            }
            if (! $user->canAccessBranch($branchId)) {
                throw new AccessDeniedHttpException('You cannot access this branch.');
            }

            return [$branchId];
        }

        $ids = $user->accessibleBranchIds();

        return $ids === null ? null : array_values($ids);
    }

    /**
     * AC-01: a write that covers the whole organization (settings, the chart, entries without a
     * branch) needs access to every branch. 403 otherwise.
     */
    public function requireAllBranches(TenantUser $user, string $message): void
    {
        if ($user->accessibleBranchIds() !== null) {
            throw new AccessDeniedHttpException($message);
        }
    }
}
