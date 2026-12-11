<?php

namespace App\Modules\Accounting\Presentation\Http\Controllers;

use App\Modules\Accounting\Application\Actions\SaveAccountMappings;
use App\Modules\Accounting\Application\Queries\MappingQueries;
use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * ACC3a: Settings → Account mapping — which account each automatic posting purpose uses.
 */
class AccountMappingController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly AccountingSettings $settings,
    ) {}

    /**
     * Account mappings
     *
     * `purposes`: every mappable posting purpose (system keys such as `sales`, `cash`, and
     * `expense_category:<uuid>`) with its account `type`, whether it is a `money` purpose (those
     * may differ per branch) and `default_account_id`, the account it posts to when unmapped
     * (null for an expense category not posted yet). `mappings`: `[{purpose, branch_id, account_id}]`.
     */
    public function index(MappingQueries $queries): JsonResponse
    {
        $org = $this->tenant->requireOrganization();
        $this->settings->get($org);

        return ApiResponse::success($queries->forOrganization($org));
    }

    /**
     * Save account mappings
     *
     * Replaces every mapping with `mappings: [{purpose, branch_id?, account_id}]` (an empty list
     * puts every purpose back on its default account). `branch_id` only for money purposes. The
     * account must be active, of the purpose's type, and a money account for money purposes
     * (else 422). Applies to postings made from now on; existing journals stay as they are.
     * Needs access to every branch (the mapping is organization-wide).
     */
    public function update(Request $request, SaveAccountMappings $save, MappingQueries $queries): JsonResponse
    {
        $org = $this->tenant->requireOrganization();
        $this->settings->get($org);
        /** @var TenantUser $user */
        $user = $request->user();
        if ($user->accessibleBranchIds() !== null) {
            throw new AccessDeniedHttpException('Account mapping covers every branch; it needs access to all branches.');
        }

        $data = $request->validate([
            'mappings' => ['present', 'array', 'max:500'],
            'mappings.*.purpose' => ['required', 'string', 'max:80'],
            'mappings.*.branch_id' => ['nullable', 'uuid'],
            'mappings.*.account_id' => ['required', 'uuid'],
        ]);
        $save($org, array_values($data['mappings']), (string) $user->getAuthIdentifier());

        return ApiResponse::success($queries->forOrganization($org));
    }
}
