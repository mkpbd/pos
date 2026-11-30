<?php

namespace App\Modules\Purchasing\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseApprovalBranchLimit;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseApprovalSettings;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Saves the organization's purchase approval limits (SC2). Changes apply to documents
 * submitted afterwards; submitted documents keep the level decided at submission.
 * SC8: a branch can have its own auto-approve and manager limits (branch() / resetBranch()).
 */
class UpdateApprovalSettings
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly AuditTrail $audit,
        private readonly BranchDirectory $branches,
    ) {}

    /**
     * @param  array{auto_approve_limit?: string, manager_limit?: string, require_po_approval?: bool, price_tolerance_percent?: string, inspection_required?: bool}  $data
     */
    public function __invoke(array $data): PurchaseApprovalSettings
    {
        $organizationId = $this->tenant->requireOrganization();

        return DB::transaction(function () use ($organizationId, $data) {
            $settings = PurchaseApprovalSettings::query()->lockForUpdate()->first()
                ?? new PurchaseApprovalSettings(['organization_id' => $organizationId] + PurchaseApprovalSettings::DEFAULTS);
            $fields = array_keys(PurchaseApprovalSettings::DEFAULTS);
            $before = $settings->exists ? $settings->only($fields) : [];

            $values = array_intersect_key($data, PurchaseApprovalSettings::DEFAULTS);
            foreach (['auto_approve_limit', 'manager_limit', 'price_tolerance_percent'] as $field) {
                if (isset($values[$field])) {
                    $values[$field] = Decimal::round((string) $values[$field], 2);
                }
            }
            foreach (['require_po_approval', 'inspection_required'] as $field) {
                if (array_key_exists($field, $values)) {
                    $values[$field] = filter_var($values[$field], FILTER_VALIDATE_BOOLEAN);
                }
            }
            $auto = (string) ($values['auto_approve_limit'] ?? $settings->auto_approve_limit);
            $manager = (string) ($values['manager_limit'] ?? $settings->manager_limit);
            if (Decimal::compare($auto, $manager) > 0) {
                throw ValidationException::withMessages(['auto_approve_limit' => ['The auto-approve limit cannot be above the manager limit.']]);
            }

            $settings->fill($values)->save();
            $this->audit->record('purchase_approval_settings.updated', $settings, old: $before, new: $settings->only($fields));

            return $settings;
        });
    }

    /**
     * SC8: sets a branch's own limits (auto ≤ manager).
     *
     * @param  array{auto_approve_limit: string, manager_limit: string}  $data
     */
    public function branch(string $branchId, array $data): PurchaseApprovalBranchLimit
    {
        $organizationId = $this->tenant->requireOrganization();
        $this->requireBranch($branchId, $organizationId);
        $values = [
            'auto_approve_limit' => Decimal::round((string) $data['auto_approve_limit'], 2),
            'manager_limit' => Decimal::round((string) $data['manager_limit'], 2),
        ];
        if (Decimal::compare($values['auto_approve_limit'], $values['manager_limit']) > 0) {
            throw ValidationException::withMessages(['auto_approve_limit' => ['The auto-approve limit cannot be above the manager limit.']]);
        }

        return DB::transaction(function () use ($organizationId, $branchId, $values) {
            $limit = PurchaseApprovalBranchLimit::query()->where('branch_id', $branchId)->lockForUpdate()->first()
                ?? new PurchaseApprovalBranchLimit(['organization_id' => $organizationId, 'branch_id' => $branchId]);
            $before = $limit->exists ? $limit->only(['auto_approve_limit', 'manager_limit']) : [];
            $limit->fill($values)->save();
            $this->audit->record('purchase_approval_settings.branch_updated', $limit, old: $before, new: ['branch_id' => $branchId] + $limit->only(['auto_approve_limit', 'manager_limit']));

            return $limit;
        });
    }

    /** SC8: the branch goes back to the organization's limits. */
    public function resetBranch(string $branchId): void
    {
        $organizationId = $this->tenant->requireOrganization();
        $this->requireBranch($branchId, $organizationId);

        DB::transaction(function () use ($branchId) {
            $limit = PurchaseApprovalBranchLimit::query()->where('branch_id', $branchId)->lockForUpdate()->first();
            if ($limit === null) {
                return;
            }
            $limit->delete();
            $this->audit->record('purchase_approval_settings.branch_reset', $limit, old: ['branch_id' => $branchId] + $limit->only(['auto_approve_limit', 'manager_limit']));
        });
    }

    private function requireBranch(string $branchId, string $organizationId): void
    {
        if ($this->branches->filterOwned([$branchId], $organizationId) === []) {
            throw new NotFoundHttpException;
        }
    }
}
