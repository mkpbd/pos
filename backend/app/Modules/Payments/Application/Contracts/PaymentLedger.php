<?php

namespace App\Modules\Payments\Application\Contracts;

use App\Modules\Payments\Domain\LedgerEntry;
use App\Modules\Payments\Domain\PaymentSource;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;

/**
 * The organization-wide payments ledger and the register drawers behind it. Other modules
 * (Sales, Expenses) call it inside their own transaction, so a document and the money it
 * moved commit or roll back together.
 */
interface PaymentLedger
{
    /**
     * The actor's open register session in the branch, locked until the transaction ends.
     *
     * @return array{id: string, number: string, cash_register_id: string}
     *
     * @throws BusinessRuleViolation CASH_SESSION_REQUIRED
     */
    public function requireSession(TenantUser $actor, string $branchId): array;

    /**
     * ST1: the actor's open register session in any branch (not locked), or null — lets a
     * document that may name no branch (a supplier payment) book to the drawer's branch.
     *
     * @return array{id: string, number: string, branch_id: string, cash_register_id: string}|null
     */
    public function openSession(TenantUser $actor): ?array;

    /**
     * Appends the entries. Cash needs the actor's open session in the branch (the drawer it
     * goes into or comes out of) and cannot take the drawer below zero; other methods are
     * linked to that session when one is open. Entries are immutable.
     *
     * @param  list<LedgerEntry>  $entries
     *
     * @throws BusinessRuleViolation CASH_SESSION_REQUIRED, INSUFFICIENT_CASH
     */
    public function record(TenantUser $actor, string $branchId, array $entries, PaymentSource $source): void;

    /**
     * Appends entries that do not pass through a register drawer (ADR-006): money confirmed
     * by staff or a gateway for a document such as a web order. `$actorId` is the staff user
     * who confirmed it (null = system). Cash needs a drawer, so cash entries are refused.
     *
     * @param  list<LedgerEntry>  $entries
     *
     * @throws BusinessRuleViolation CASH_SESSION_REQUIRED
     */
    public function recordSystem(string $branchId, array $entries, PaymentSource $source, ?string $actorId = null): void;

    /**
     * The ledger entries of one document, oldest first.
     *
     * @return list<array{id: string, direction: string, method: string, method_label: string, amount: string, reference: ?string, created_at: ?string, created_by: ?string}>
     */
    public function entriesOf(string $sourceType, string $sourceId): array;

    /**
     * REG1: whether money totals per payment method must be kept from this viewer — they lack
     * `cash_registers.view` (so they get blind closes) and a register of the branch (null =
     * every branch they can access) closes blind, so such totals would reveal the cash its
     * drawer should hold.
     */
    public function hidesDrawerCash(TenantUser $viewer, ?string $branchId = null): bool;
}
