<?php

namespace App\Modules\Inventory\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Inventory\Application\Actions\UpdateReplenishmentSettings;
use App\Modules\Inventory\Application\Contracts\ReplenishmentData;
use App\Modules\Inventory\Presentation\Http\Requests\UpdateReplenishmentSettingsRequest;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;

/**
 * The organization's replenishment settings (SC1).
 */
class ReplenishmentSettingsController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly ReplenishmentData $replenishment,
        private readonly BranchDirectory $branches,
    ) {}

    /**
     * Replenishment settings
     *
     * Defaults until saved: no source store, 14 coverage, 30 velocity and 3 safety days; SC6: a
     * write-off approval limit of 5000.00 (changing it needs `inventory.approve_write_off`).
     */
    public function show(): JsonResponse
    {
        return ApiResponse::success($this->present());
    }

    public function update(UpdateReplenishmentSettingsRequest $request, UpdateReplenishmentSettings $update): JsonResponse
    {
        // SC6: whoever writes stock off cannot raise the limit that sends write-offs for approval.
        if ($request->has('write_off_approval_limit') && ! $request->user()->can('inventory.approve_write_off')) {
            throw new AuthorizationException('Changing the write-off approval limit needs the permission to approve write-offs.');
        }
        $update($request->validated());

        return ApiResponse::success($this->present());
    }

    /**
     * @return array<string, mixed>
     */
    private function present(): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $settings = $this->replenishment->settings($organizationId);
        $source = $settings['source_store_id'] === null ? null
            : ($this->branches->storeSummaries($organizationId, [$settings['source_store_id']])[$settings['source_store_id']] ?? null);

        return ['source_store' => $source] + $settings;
    }
}
