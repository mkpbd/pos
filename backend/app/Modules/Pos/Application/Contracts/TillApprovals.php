<?php

namespace App\Modules\Pos\Application\Contracts;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;

/**
 * POS1a: manager approvals given at the till (`POST /pos/approvals`), for the Sales cart pricing
 * and checkout. An approval belongs to the organization in context and to the cashier who asked
 * for it, is valid for 10 minutes and is used by one sale.
 *
 * - `price_override` is bound to `details.variant_id` (any price the cashier then sends);
 * - `discount` covers the cart's manual item and invoice discounts;
 * - `return` (POS1c, approver needs `returns.approve`) is bound to `details.sale_id` — the
 *   original invoice of an exchange at the till; it is consumed by the exchange's new sale;
 * - `no_sale` (POS1d, approver needs `pos.no_sale`) opens the cash drawer without a sale; it is
 *   consumed by the drawer opening (its id goes where a sale id goes);
 * - `register_close` (REG1, approver needs `cash_registers.manage`) is bound to
 *   `details.session_id` — the register session whose variance passes the register's limit; it
 *   is consumed by the close (the session id goes where a sale id goes);
 * - `credit` (CT1, approver needs `sales.credit_override`) is bound to `details.customer_id` and
 *   lets at most `details.due` stay due on their account outside their credit terms.
 */
interface TillApprovals
{
    public const PRICE_OVERRIDE = 'price_override';

    public const DISCOUNT = 'discount';

    public const RETURN = 'return';

    /** POS1d: opening the cash drawer without a sale (approver needs `pos.no_sale`; no details). */
    public const NO_SALE = 'no_sale';

    /** REG1: closing a register with a variance beyond its limit (approver needs `cash_registers.manage`). */
    public const REGISTER_CLOSE = 'register_close';

    /** CT1: a credit sale outside the customer's terms (approver needs `sales.credit_override`). */
    public const CREDIT = 'credit';

    /**
     * Checks an approval for this requester and action. For `price_override` pass
     * `['variant_id' => …]`, for `return` pass `['sale_id' => …]` (the original invoice), for
     * `register_close` pass `['session_id' => …]`, for `credit` pass `['customer_id' => …, 'due' => …]`; an
     * optional `store_id` must match the store it was given at, an optional `branch_id` (AC0) the
     * branch of that store.
     *
     * @param  array<string, mixed>  $details
     * @return array{id: string, approver_id: string, approver_name: string}
     *
     * @throws BusinessRuleViolation APPROVAL_INVALID — unknown, expired, used, another user's, action, variant, sale, session, customer, store or branch, or a larger due
     */
    public function check(string $approvalId, string $requesterId, string $action, array $details): array;

    /**
     * Marks the approval used by the sale — inside the checkout transaction, with the row locked.
     * Consuming it again for the same sale is a no-op (one approval may cover several lines of
     * the same variant).
     *
     * @throws BusinessRuleViolation APPROVAL_INVALID — unknown, expired or used by another sale
     */
    public function consume(string $approvalId, string $saleId): void;
}
