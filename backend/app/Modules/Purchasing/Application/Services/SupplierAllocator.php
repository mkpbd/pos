<?php

namespace App\Modules\Purchasing\Application\Services;

use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Purchasing\Application\Queries\SupplierBills;
use App\Modules\Purchasing\Infrastructure\Models\SupplierAllocation;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * SC4a: writes `supplier_allocations` — which credits (payments, returns, an opening advance)
 * settle which bills (receipts, charges, vouchers, refunds, the opening balance). Every write
 * runs inside the caller's transaction after `lock()`, a transaction-scoped advisory lock keyed
 * on the supplier (`supplier-allocations:{supplier id}`), so the checked invariants hold under
 * concurrency:
 *
 *  - Σ allocations of a credit ≤ the credit's amount;
 *  - Σ allocations of a bill ≤ the bill's amount;
 *  - both sides belong to the same supplier and organization (looked up by both).
 *
 * The supplier balance (SupplierAccount) is never touched. Every allocation created or deleted is
 * audited (`supplier_allocation.created` / `.deleted`, with the amounts and the reason).
 */
class SupplierAllocator
{
    public function __construct(
        private readonly SupplierBills $bills,
        private readonly TenantContext $tenant,
        private readonly OrganizationDate $dates,
        private readonly AuditTrail $audit,
    ) {}

    public static function lock(string $supplierId): void
    {
        DB::select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ['supplier-allocations:'.$supplierId]);
    }

    /** The supplier's bill (with `paid` / `open`), or null. */
    public function bill(string $supplierId, string $type, ?string $id): ?object
    {
        if (! in_array($type, SupplierBills::DEBIT_TYPES, true) || ($type !== 'opening_balance' && ! is_string($id))) {
            return null;
        }

        return $this->bills->debits($this->tenant->requireOrganization(), $this->dates->timezone())
            ->where('supplier_id', $supplierId)->where('type', $type)
            ->when($type === 'opening_balance', fn ($q) => $q->whereNull('id'), fn ($q) => $q->where('id', $id))
            ->first();
    }

    /** The supplier's credit (with `allocated` / `unallocated`), or null. */
    public function credit(string $supplierId, string $type, ?string $id): ?object
    {
        if (! in_array($type, SupplierBills::CREDIT_TYPES, true) || ($type !== 'opening_balance' && ! is_string($id))) {
            return null;
        }

        return $this->bills->credits($this->tenant->requireOrganization(), $this->dates->timezone())
            ->where('supplier_id', $supplierId)->where('type', $type)
            ->when($type === 'opening_balance', fn ($q) => $q->whereNull('id'), fn ($q) => $q->where('id', $id))
            ->first();
    }

    /**
     * Applies a credit to the listed bills: each amount ≤ the bill's open amount, all together
     * ≤ the credit's unallocated amount (422 on `allocations.{i}.*` otherwise). The caller holds lock().
     *
     * @param  list<array{debit_type: string, debit_id?: ?string, amount: string}>  $lines
     * @return list<SupplierAllocation>
     */
    public function apply(string $supplierId, string $creditType, ?string $creditId, array $lines, string $on, ?string $userId, string $source): array
    {
        $credit = $this->credit($supplierId, $creditType, $creditId)
            ?? throw ValidationException::withMessages(['credit_id' => ['The selected credit does not exist.']]);
        $left = Decimal::round((string) $credit->unallocated, 2);
        $created = [];
        foreach (array_values($lines) as $i => $line) {
            $amount = Decimal::round((string) $line['amount'], 2);
            if (Decimal::compare($amount, '0') <= 0) {
                throw ValidationException::withMessages(["allocations.{$i}.amount" => ['The amount must be greater than zero.']]);
            }
            $bill = $this->bill($supplierId, (string) $line['debit_type'], $line['debit_id'] ?? null)
                ?? throw ValidationException::withMessages(["allocations.{$i}.debit_id" => ['The selected bill does not exist.']]);
            $open = Decimal::round((string) $bill->open, 2);
            if (Decimal::compare($amount, $open) > 0) {
                throw ValidationException::withMessages(["allocations.{$i}.amount" => [__('More than the bill\'s open amount (:open).', ['open' => $open])]]);
            }
            if (Decimal::compare($amount, $left) > 0) {
                throw ValidationException::withMessages(["allocations.{$i}.amount" => [__('The allocations add up to more than the credit\'s unallocated amount (:number).', ['number' => $credit->number])]]);
            }
            $created[] = $this->create($supplierId, $creditType, $creditId, $bill->type, $bill->id, $amount, $on, $userId, $source);
            $left = Decimal::sub($left, $amount, 2);
        }

        return $created;
    }

    /**
     * Applies up to `$amount` of a credit to the supplier's open bills, oldest due date first
     * (`$first` — e.g. the receipt a return was made against — first). The rest stays unallocated.
     *
     * @param  array{type: string, id: ?string}|null  $first
     * @return list<SupplierAllocation>
     */
    public function applyOldestFirst(string $supplierId, string $creditType, ?string $creditId, string $amount, string $on, ?string $userId, string $source, ?array $first = null): array
    {
        $bills = SupplierBills::dueOrder($this->bills->debits($this->tenant->requireOrganization(), $this->dates->timezone())
            ->where('supplier_id', $supplierId)->where('open', '>', 0))->get()->all();
        if ($first !== null) {
            usort($bills, fn (object $a, object $b) => (int) ($b->type === $first['type'] && $b->id === $first['id']) <=> (int) ($a->type === $first['type'] && $a->id === $first['id']));
        }

        $left = Decimal::round($amount, 2);
        $created = [];
        foreach ($bills as $bill) {
            if (Decimal::compare($left, '0') <= 0) {
                break;
            }
            $take = Decimal::min($left, Decimal::round((string) $bill->open, 2));
            $created[] = $this->create($supplierId, $creditType, $creditId, $bill->type, $bill->id, $take, $on, $userId, $source);
            $left = Decimal::sub($left, $take, 2);
        }

        return $created;
    }

    /**
     * A bill that consumes credit (a refund): settled from the supplier's unallocated credits,
     * oldest first, up to its amount. Whatever no credit covers stays open.
     *
     * @return list<SupplierAllocation>
     */
    public function settleFromCredits(string $supplierId, string $debitType, string $debitId, string $amount, string $on, ?string $userId, string $source): array
    {
        $credits = SupplierBills::creditOrder($this->bills->credits($this->tenant->requireOrganization(), $this->dates->timezone())
            ->where('supplier_id', $supplierId)->where('unallocated', '>', 0))->get();

        $left = Decimal::round($amount, 2);
        $created = [];
        foreach ($credits as $credit) {
            if (Decimal::compare($left, '0') <= 0) {
                break;
            }
            $take = Decimal::min($left, Decimal::round((string) $credit->unallocated, 2));
            $created[] = $this->create($supplierId, $credit->type, $credit->id, $debitType, $debitId, $take, $on, $userId, $source);
            $left = Decimal::sub($left, $take, 2);
        }

        return $created;
    }

    /**
     * Deletes every allocation of a credit (`credit`) or bill (`debit`) — a voided payment or
     * refund — so what it settled re-opens. Audited with the amounts.
     */
    public function release(string $side, string $type, string $id, string $reason): int
    {
        $rows = SupplierAllocation::query()->where("{$side}_type", $type)->where("{$side}_id", $id)->get();
        foreach ($rows as $allocation) {
            $this->delete($allocation, $reason);
        }

        return $rows->count();
    }

    public function delete(SupplierAllocation $allocation, string $reason): void
    {
        $allocation->delete();
        $this->audit->record('supplier_allocation.deleted', $allocation, old: self::values($allocation), context: ['reason' => $reason]);
    }

    /** Today in the organization's timezone. */
    public function today(): string
    {
        return $this->dates->today();
    }

    private function create(string $supplierId, string $creditType, ?string $creditId, string $debitType, ?string $debitId, string $amount, string $on, ?string $userId, string $source): SupplierAllocation
    {
        $allocation = SupplierAllocation::query()->create([
            'supplier_id' => $supplierId,
            'credit_type' => $creditType,
            'credit_id' => $creditId,
            'debit_type' => $debitType,
            'debit_id' => $debitId,
            'amount' => $amount,
            'allocated_on' => $on,
            'created_by' => $userId,
        ]);
        $this->audit->record('supplier_allocation.created', $allocation, new: self::values($allocation), context: ['source' => $source]);

        return $allocation;
    }

    /**
     * @return array<string, mixed>
     */
    private static function values(SupplierAllocation $allocation): array
    {
        return [
            'supplier_id' => $allocation->supplier_id,
            'credit_type' => $allocation->credit_type,
            'credit_id' => $allocation->credit_id,
            'debit_type' => $allocation->debit_type,
            'debit_id' => $allocation->debit_id,
            'amount' => $allocation->amount,
            'allocated_on' => $allocation->allocated_on->toDateString(),
        ];
    }
}
