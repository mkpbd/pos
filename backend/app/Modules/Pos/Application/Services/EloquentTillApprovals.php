<?php

namespace App\Modules\Pos\Application\Services;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Pos\Application\Contracts\TillApprovals;
use App\Modules\Pos\Infrastructure\Models\PosApproval;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * POS1a: approvals of the organization in context (the tenant scope of PosApproval).
 */
class EloquentTillApprovals implements TillApprovals
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly UserDirectory $users,
        private readonly BranchDirectory $branches,
    ) {}

    public function check(string $approvalId, string $requesterId, string $action, array $details): array
    {
        $approval = Str::isUuid($approvalId) ? PosApproval::query()->find($approvalId) : null;

        if ($approval === null
            || $approval->requester_id !== $requesterId
            || $approval->action !== $action
            || $approval->used_at !== null
            || $approval->expires_at->isPast()
            || ($action === self::PRICE_OVERRIDE && ($approval->details['variant_id'] ?? null) !== ($details['variant_id'] ?? null))
            || ($action === self::RETURN && (($details['sale_id'] ?? null) === null || ($approval->details['sale_id'] ?? null) !== $details['sale_id']))
            || ($action === self::REGISTER_CLOSE && (($details['session_id'] ?? null) === null || ($approval->details['session_id'] ?? null) !== $details['session_id']))
            || ($action === self::CREDIT && (($details['customer_id'] ?? null) === null || ($approval->details['customer_id'] ?? null) !== $details['customer_id']
                || Decimal::compare((string) $details['due'], (string) ($approval->details['due'] ?? '0')) > 0))
            || (isset($details['store_id']) && $approval->store_id !== $details['store_id'])
            // AC0: given at a store of this branch (the approver was checked for that branch).
            || (isset($details['branch_id']) && ($this->branches->store($approval->store_id, $this->tenant->requireOrganization())['branch_id'] ?? null) !== $details['branch_id'])
        ) {
            throw self::invalid($action);
        }

        $names = $this->users->names($this->tenant->requireOrganization(), [$approval->approver_id]);

        return [
            'id' => $approval->id,
            'approver_id' => $approval->approver_id,
            'approver_name' => $names[$approval->approver_id] ?? '',
        ];
    }

    public function consume(string $approvalId, string $saleId): void
    {
        DB::transaction(function () use ($approvalId, $saleId) {
            $approval = Str::isUuid($approvalId) ? PosApproval::query()->lockForUpdate()->find($approvalId) : null;

            if ($approval !== null && $approval->used_at !== null && $approval->sale_id === $saleId) {
                return;
            }
            if ($approval === null || $approval->used_at !== null || $approval->expires_at->isPast()) {
                throw self::invalid($approval?->action);
            }

            $approval->forceFill(['used_at' => now(), 'sale_id' => $saleId])->save();
        });
    }

    /** `details.action` tells the till which of the sale's approvals to ask for again. */
    public static function invalid(?string $action = null): BusinessRuleViolation
    {
        return new BusinessRuleViolation('APPROVAL_INVALID', 'The manager approval is no longer valid. Ask for approval again.', array_filter(['action' => $action]));
    }
}
