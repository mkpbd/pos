<?php

namespace App\Modules\Sales\Application\Services;

use App\Modules\Pos\Application\Contracts\TillApprovals;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\Gate;

/**
 * CT1: whether an amount may stay due on a customer's account. The seller needs `sales.credit`,
 * the customer no overdue debt and room in the credit limit. Outside those terms the sale needs
 * someone with `sales.credit_override`: the seller themselves, by saying so (`credit_override`),
 * or a manager's PIN at the till (`credit_approval_id`, for this customer and at most the
 * approved amount).
 */
class CreditTerms
{
    public function __construct(
        private readonly CustomerCredit $credit,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * Inside the sale's transaction: locks the customer's credit until it ends.
     *
     * @param  array<string, mixed>  $customer
     * @param  array<string, mixed>  $data  the checkout: `credit_override`?, `credit_approval_id`?
     * @return array{reason: string, approver_id: string, approval_id: ?string}|null null within the terms
     *
     * @throws BusinessRuleViolation CREDIT_SALE_NOT_ALLOWED, CREDIT_OVERDUE, CREDIT_LIMIT_EXCEEDED, APPROVAL_INVALID
     */
    public function authorize(TenantUser $actor, string $storeId, array $customer, string $due, array $data): ?array
    {
        $this->credit->lock($customer['id']);
        $outside = $this->outside($customer, $due);
        $problem = Gate::forUser($actor)->allows('sales.credit') ? $outside
            : new BusinessRuleViolation('CREDIT_SALE_NOT_ALLOWED', 'You are not allowed to sell on credit; collect the full amount.', ['due' => $due]);
        if ($problem === null) {
            return null;
        }
        // For the audit log the customer's terms say more than that the seller needed a manager.
        $reason = ($outside ?? $problem)->errorCode;
        $actorId = (string) $actor->getAuthIdentifier();
        if (($data['credit_override'] ?? false) && Gate::forUser($actor)->allows('sales.credit_override')) {
            return ['reason' => $reason, 'approver_id' => $actorId, 'approval_id' => null];
        }
        if (blank($data['credit_approval_id'] ?? null)) {
            throw $problem;
        }
        // Resolved here: the Pos module sells through this one.
        $approval = app(TillApprovals::class)->check($data['credit_approval_id'], $actorId, TillApprovals::CREDIT, [
            'customer_id' => $customer['id'],
            'due' => $due,
            'store_id' => $storeId,
        ]);

        return ['reason' => $reason, 'approver_id' => $approval['approver_id'], 'approval_id' => $approval['id']];
    }

    /**
     * Uses up the approval and records who let the sale pass the terms, and why it needed them.
     *
     * @param  array{reason: string, approver_id: string, approval_id: ?string}  $approved
     */
    public function settle(Sale $sale, array $approved): void
    {
        if ($approved['approval_id'] !== null) {
            app(TillApprovals::class)->consume($approved['approval_id'], $sale->id);
        }
        $this->audit->record('sale.credit_approved', $sale, new: [
            'number' => $sale->number,
            'due' => $sale->due_total,
            'reason' => $approved['reason'],
            'approved_by' => $approved['approver_id'],
        ]);
    }

    /**
     * Why the due does not fit the customer's own terms; null when it does.
     *
     * @param  array<string, mixed>  $customer
     */
    private function outside(array $customer, string $due): ?BusinessRuleViolation
    {
        $position = $this->credit->position($customer);
        $problem = CustomerCredit::problem($position, $due);
        if ($problem === CustomerCredit::OVERDUE) {
            return new BusinessRuleViolation('CREDIT_OVERDUE', "{$customer['name']} has {$position['overdue']} overdue since {$position['pay_by']}.", [
                'overdue' => $position['overdue'],
                'pay_by' => $position['pay_by'],
                'due' => $due,
            ]);
        }
        if ($problem === CustomerCredit::LIMIT) {
            // CT3: online orders on credit that are not delivered yet take room too.
            $held = Decimal::isZero($position['held']) ? '' : " and {$position['held']} is held for online orders";

            return new BusinessRuleViolation('CREDIT_LIMIT_EXCEEDED', "{$customer['name']} can owe at most {$position['credit_limit']}; {$position['outstanding']} is already outstanding{$held}.", [
                'credit_limit' => $position['credit_limit'],
                'outstanding' => $position['outstanding'],
                'held' => $position['held'],
                'available' => $position['available'],
                'due' => $due,
            ]);
        }

        return null;
    }
}
