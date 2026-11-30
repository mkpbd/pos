<?php

namespace App\Modules\Purchasing\Application\Actions;

use App\Modules\Purchasing\Application\Queries\SupplierBills;
use App\Modules\Purchasing\Application\Services\SupplierAllocator;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * SC4a backfill (run by the `create_supplier_allocations` migration): for every supplier, its
 * unallocated credits (oldest first) settle its open bills (oldest due date first) — the same
 * "oldest first" picture the on-account balance gave, so nothing a user sees jumps. Each
 * allocation is dated the later of the two documents' dates.
 *
 * Idempotent: it only matches what is still unallocated against what is still open, and after a
 * run one side of every supplier is exhausted, so a second run creates nothing. A system action:
 * no user; each supplier touched gets one `supplier_allocation.backfilled` audit row (count and
 * amount). Runs without a tenant context (explicit organization everywhere).
 */
class BackfillSupplierAllocations
{
    public function __construct(private readonly SupplierBills $bills) {}

    /**
     * @return int allocations created
     */
    public function run(?string $organizationId = null): int
    {
        $created = 0;
        $organizations = DB::table('organizations')->when($organizationId, fn ($q, string $id) => $q->where('id', $id))->orderBy('id')->get(['id', 'timezone']);
        foreach ($organizations as $organization) {
            $timezone = is_string($organization->timezone) && $organization->timezone !== '' ? $organization->timezone : (string) config('app.timezone');
            $withCredit = $this->bills->credits($organization->id, $timezone)->where('unallocated', '>', 0)->distinct()->pluck('supplier_id')->all();
            $withBills = $this->bills->debits($organization->id, $timezone)->where('open', '>', 0)->distinct()->pluck('supplier_id')->all();
            $suppliers = array_values(array_intersect($withCredit, $withBills));
            sort($suppliers);
            foreach ($suppliers as $supplierId) {
                $created += DB::transaction(fn () => $this->supplier($organization->id, $timezone, (string) $supplierId));
            }
        }

        return $created;
    }

    private function supplier(string $organizationId, string $timezone, string $supplierId): int
    {
        SupplierAllocator::lock($supplierId);
        $credits = SupplierBills::creditOrder($this->bills->credits($organizationId, $timezone)->where('supplier_id', $supplierId)->where('unallocated', '>', 0))->get()->all();
        $bills = SupplierBills::dueOrder($this->bills->debits($organizationId, $timezone)->where('supplier_id', $supplierId)->where('open', '>', 0))->get()->all();

        $rows = [];
        $total = '0.00';
        $now = now();
        $c = 0;
        $b = 0;
        $creditLeft = $credits === [] ? '0' : Decimal::round((string) $credits[0]->unallocated, 2);
        $billLeft = $bills === [] ? '0' : Decimal::round((string) $bills[0]->open, 2);
        while ($c < count($credits) && $b < count($bills)) {
            $take = Decimal::min($creditLeft, $billLeft);
            $credit = $credits[$c];
            $bill = $bills[$b];
            $creditDate = substr((string) $credit->date, 0, 10);
            $billDate = substr((string) $bill->date, 0, 10);
            $rows[] = [
                'id' => (string) Str::uuid7(),
                'organization_id' => $organizationId,
                'supplier_id' => $supplierId,
                'credit_type' => $credit->type,
                'credit_id' => $credit->id,
                'debit_type' => $bill->type,
                'debit_id' => $bill->id,
                'amount' => $take,
                'allocated_on' => max($creditDate, $billDate),
                'created_by' => null,
                'created_at' => $now,
            ];
            $total = Decimal::add($total, $take, 2);
            $creditLeft = Decimal::sub($creditLeft, $take, 2);
            $billLeft = Decimal::sub($billLeft, $take, 2);
            if (Decimal::compare($creditLeft, '0') <= 0 && ++$c < count($credits)) {
                $creditLeft = Decimal::round((string) $credits[$c]->unallocated, 2);
            }
            if (Decimal::compare($billLeft, '0') <= 0 && ++$b < count($bills)) {
                $billLeft = Decimal::round((string) $bills[$b]->open, 2);
            }
        }
        if ($rows === []) {
            return 0;
        }

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('supplier_allocations')->insert($chunk);
        }
        DB::table('audit_logs')->insert([
            'id' => (string) Str::uuid7(),
            'organization_id' => $organizationId,
            'action' => 'supplier_allocation.backfilled',
            'subject_type' => 'suppliers',
            'subject_id' => $supplierId,
            'new_values' => json_encode(['allocations' => count($rows), 'amount' => $total]),
            'context' => json_encode(['system' => true, 'rule' => 'oldest_due_first']),
            'created_at' => $now,
        ]);

        return count($rows);
    }
}
