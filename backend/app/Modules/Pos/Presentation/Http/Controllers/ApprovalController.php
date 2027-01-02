<?php

namespace App\Modules\Pos\Presentation\Http\Controllers;

use App\Modules\Authentication\Domain\Pin\PinRules;
use App\Modules\Pos\Application\Actions\GiveApproval;
use App\Modules\Pos\Application\Contracts\TillApprovals;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * POS1a: manager approval at the till — a manager picks their name and types their PIN on the
 * cashier's screen; the approval id then goes with the cart (`price_approval_id` on a line,
 * `discount_approval_id` on the cart; POS1c: `approval_id` of an exchange). Needs `pos.sell`;
 * REG1: `register_close` (a large variance when closing a register) also for
 * `cash_registers.operate` — the approver's own permission is checked by GiveApproval.
 */
class ApprovalController
{
    private const ACTIONS = [TillApprovals::PRICE_OVERRIDE, TillApprovals::DISCOUNT, TillApprovals::RETURN, TillApprovals::NO_SALE, TillApprovals::REGISTER_CLOSE, TillApprovals::CREDIT];

    /**
     * Who can approve
     *
     * Active users with a PIN, the action's permission (`price_override` → `sales.price_override`,
     * `discount` → `sales.discount`, `return` → `returns.approve`, `no_sale` → `pos.no_sale`,
     * `credit` → `sales.credit_override`) and access to the store's
     * branch — not the requester.
     */
    public function approvers(Request $request, GiveApproval $approvals): JsonResponse
    {
        $user = $this->requester($request);
        $data = $request->validate([
            'action' => ['required', Rule::in(self::ACTIONS)],
            'store_id' => ['required', 'uuid'],
        ]);
        $this->authorizeAction($user, $data['action']);

        return ApiResponse::success($approvals->approvers($user, $data['action'], $data['store_id']));
    }

    /**
     * Approve with a manager's PIN
     *
     * Valid for 10 minutes, used once by the requester's checkout. `price_override` needs
     * `details.variant_id`; `discount` may say `details.scope` (`line` / `invoice`); `return`
     * (an exchange) needs `details.sale_id`, the original invoice; `no_sale` (POS1d: open the
     * drawer without a sale) takes no details and is used by `POST /pos/drawer-openings`;
     * `register_close` (REG1) needs `details.session_id`, a register session of the store's branch
     * (another branch's is a validation error, like an unknown one); `credit` (CT1) needs
     * `details.customer_id` and `details.due`, the most that may stay due, and goes with the
     * checkout as `credit_approval_id`. Errors:
     * `APPROVER_NOT_ALLOWED`, `PIN_INVALID` (`details.attempts_left`), `PIN_LOCKED` (423,
     * `details.retry_after`), `PIN_NOT_SET`.
     */
    public function store(Request $request, GiveApproval $give): JsonResponse
    {
        $user = $this->requester($request);
        $data = $request->validate([
            'action' => ['required', Rule::in(self::ACTIONS)],
            'approver_id' => ['required', 'uuid'],
            'pin' => ['required', 'string', 'max:'.PinRules::MAX_LENGTH],
            'store_id' => ['required', 'uuid'],
            'details' => ['sometimes', 'nullable', 'array'],
            'details.variant_id' => ['required_if:action,'.TillApprovals::PRICE_OVERRIDE, 'nullable', 'uuid'],
            'details.unit_price' => ['sometimes', 'nullable', 'decimal:0,2', 'min:0.01', 'max:99999999.99'],
            'details.scope' => ['sometimes', 'nullable', Rule::in(['line', 'invoice'])],
            'details.sale_id' => ['required_if:action,'.TillApprovals::RETURN, 'nullable', 'uuid'],
            'details.customer_id' => ['required_if:action,'.TillApprovals::CREDIT, 'nullable', 'uuid'],
            'details.due' => ['required_if:action,'.TillApprovals::CREDIT, 'nullable', 'decimal:0,2', 'gt:0', 'max:9999999999999'],
            'details.session_id' => ['required_if:action,'.TillApprovals::REGISTER_CLOSE, 'nullable', 'uuid'],
        ]);
        $this->authorizeAction($user, $data['action']);

        return ApiResponse::created($give($user, $data));
    }

    /** Sellers ask for any approval; a register's operator only for closing it (REG1). */
    private function requester(Request $request): TenantUser
    {
        /** @var TenantUser $user */
        $user = $request->user();
        if (! Gate::forUser($user)->any(['pos.sell', 'cash_registers.operate'])) {
            throw new AccessDeniedHttpException;
        }

        return $user;
    }

    private function authorizeAction(TenantUser $user, string $action): void
    {
        if ($action !== TillApprovals::REGISTER_CLOSE && ! Gate::forUser($user)->allows('pos.sell')) {
            throw new AccessDeniedHttpException;
        }
    }
}
