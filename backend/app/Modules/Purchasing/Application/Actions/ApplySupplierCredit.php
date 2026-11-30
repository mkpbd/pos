<?php

namespace App\Modules\Purchasing\Application\Actions;

use App\Modules\Purchasing\Application\Services\SupplierAllocator;
use App\Modules\Purchasing\Infrastructure\Models\SupplierAllocation;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * SC4a: applies a supplier credit kept as an advance (a payment's or return's unallocated part,
 * or an opening advance) to open bills, and removes one allocation again ("unapply"). Both run
 * under the supplier's allocation lock. The user must reach the branch of the credit and of
 * every bill (documents without a branch — the opening balance, payments from before ST1 —
 * need access to every branch).
 */
class ApplySupplierCredit
{
    public function __construct(
        private readonly SupplierAllocator $allocator,
        private readonly SupplierDirectory $suppliers,
        private readonly TenantContext $tenant,
    ) {}

    /**
     * @param  array{credit_type: string, credit_id?: ?string, allocations: list<array{debit_type: string, debit_id?: ?string, amount: string}>}  $data
     * @return list<SupplierAllocation>
     */
    public function apply(TenantUser $actor, string $supplierId, array $data): array
    {
        if ($this->suppliers->find($supplierId, $this->tenant->requireOrganization()) === null) {
            throw new NotFoundHttpException;
        }

        return DB::transaction(function () use ($actor, $supplierId, $data) {
            SupplierAllocator::lock($supplierId);
            $creditId = $data['credit_id'] ?? null;
            $credit = $this->allocator->credit($supplierId, $data['credit_type'], $creditId);
            if ($credit === null || ! self::reaches($actor, $credit->branch_id)) {
                throw ValidationException::withMessages(['credit_id' => ['The selected credit does not exist.']]);
            }
            foreach (array_values($data['allocations']) as $i => $line) {
                $bill = $this->allocator->bill($supplierId, $line['debit_type'], $line['debit_id'] ?? null);
                if ($bill !== null && ! self::reaches($actor, $bill->branch_id)) {
                    throw ValidationException::withMessages(["allocations.{$i}.debit_id" => ['The selected bill does not exist.']]);
                }
            }

            return $this->allocator->apply($supplierId, $data['credit_type'], $creditId, $data['allocations'], $this->allocator->today(), $actor->getAuthIdentifier(), 'applied');
        });
    }

    public function unapply(TenantUser $actor, SupplierAllocation $allocation): void
    {
        DB::transaction(function () use ($actor, $allocation) {
            SupplierAllocator::lock($allocation->supplier_id);
            $locked = SupplierAllocation::query()->whereKey($allocation->id)->first() ?? throw new NotFoundHttpException;
            $credit = $this->allocator->credit($locked->supplier_id, $locked->credit_type, $locked->credit_id);
            $bill = $this->allocator->bill($locked->supplier_id, $locked->debit_type, $locked->debit_id);
            if (($credit !== null && ! self::reaches($actor, $credit->branch_id)) || ($bill !== null && ! self::reaches($actor, $bill->branch_id))) {
                throw new NotFoundHttpException;
            }
            $this->allocator->delete($locked, 'unapplied');
        });
    }

    private static function reaches(TenantUser $actor, ?string $branchId): bool
    {
        return $branchId === null ? $actor->accessibleBranchIds() === null : $actor->canAccessBranch($branchId);
    }
}
