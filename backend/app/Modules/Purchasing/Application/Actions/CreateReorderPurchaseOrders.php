<?php

namespace App\Modules\Purchasing\Application\Actions;

use App\Modules\Inventory\Application\Services\StockLineRules;
use App\Modules\Inventory\Application\Services\StoreAccess;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Purchasing\Application\Queries\CostEstimates;
use App\Modules\Purchasing\Application\Services\PurchasingContext;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrder;
use App\Modules\Purchasing\Infrastructure\Models\SupplierProduct;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Turns selected reorder suggestions into draft purchase orders (SC1): one draft per
 * supplier, through SavePurchaseOrder (server-side totals, numbering, audit), all in one
 * transaction. Order date = today in the organization's timezone; expected date = today +
 * the longest catalog lead time among the order's lines (7 days without a catalog row).
 * The route is idempotent (Idempotency-Key), so a retry never creates a second set.
 * AC0: a line without a unit cost (users without `products.view_cost` see none) gets the
 * estimate the suggestion is built on — the supplier's catalog price, else the last receipt
 * cost, else the product's purchase price (CostEstimates).
 */
class CreateReorderPurchaseOrders
{
    public function __construct(
        private readonly PurchasingContext $context,
        private readonly StoreAccess $storeAccess,
        private readonly StockLineRules $lineRules,
        private readonly SupplierDirectory $suppliers,
        private readonly OrganizationDate $dates,
        private readonly SavePurchaseOrder $save,
        private readonly CostEstimates $estimates,
    ) {}

    /**
     * @param  array{store_id: string, lines: list<array{variant_id: string, supplier_id: string, quantity: string, unit_cost?: ?string}>}  $data
     * @return list<PurchaseOrder>
     */
    public function __invoke(TenantUser $actor, array $data): array
    {
        $organizationId = $this->context->organizationId();
        $store = $this->storeAccess->require($actor, $data['store_id']);
        $lines = array_values($data['lines']);
        $variants = $this->lineRules->validate($organizationId, $lines, 'in', requireTracked: true, checkBatches: false, requireSellable: true);

        $errors = [];
        $groups = [];
        foreach ($lines as $i => $line) {
            $supplier = $this->suppliers->find($line['supplier_id'], $organizationId);
            if ($supplier === null || $supplier['archived']) {
                $errors["lines.{$i}.supplier_id"] = ['The selected supplier does not exist.'];
            } elseif (! $supplier['is_active']) {
                $errors["lines.{$i}.supplier_id"] = [__(':supplier is inactive.', ['supplier' => $supplier['name']])];
            }
            $groups[$line['supplier_id']][] = $line;
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        $catalog = SupplierProduct::query()
            ->whereIn('supplier_id', array_keys($groups))
            ->whereIn('variant_id', array_column($lines, 'variant_id'))
            ->get(['supplier_id', 'variant_id', 'lead_time_days', 'pack_size'])
            ->keyBy(fn (SupplierProduct $p) => $p->supplier_id.'|'.$p->variant_id);
        $leadTimes = $catalog->map(fn (SupplierProduct $p) => $p->lead_time_days);
        $today = CarbonImmutable::parse($this->dates->today());
        $uncosted = array_values(array_filter($lines, fn (array $l) => ($l['unit_cost'] ?? null) === null));
        $estimates = $uncosted === [] ? [] : $this->estimates->forVariants(
            $organizationId,
            array_column($uncosted, 'variant_id'),
            array_column($uncosted, 'supplier_id', 'variant_id'),
        );

        return DB::transaction(function () use ($actor, $store, $groups, $leadTimes, $today, $catalog, $variants, $estimates) {
            $orders = [];
            foreach ($groups as $supplierId => $supplierLines) {
                $lead = max(array_map(fn (array $l) => $leadTimes[$supplierId.'|'.$l['variant_id']] ?? SupplierProduct::DEFAULT_LEAD_TIME_DAYS, $supplierLines));
                $orders[] = ($this->save)($actor, null, [
                    'supplier_id' => $supplierId,
                    'store_id' => $store['id'],
                    'order_date' => $today->toDateString(),
                    'expected_date' => $today->addDays($lead)->toDateString(),
                    'notes' => 'Created from reorder suggestions.',
                    'lines' => array_map(fn (array $l) => [
                        'variant_id' => $l['variant_id'],
                        'quantity' => $l['quantity'],
                        'unit_cost' => $l['unit_cost'] ?? $estimates[$l['variant_id']]['estimated_unit_cost'],
                        ...self::pack($l, $catalog->get($supplierId.'|'.$l['variant_id'])?->pack_size, $variants[$l['variant_id']]['packs'] ?? []),
                    ], $supplierLines),
                ]);
            }

            return $orders;
        });
    }

    /**
     * SC8: a line is ordered in cartons when the supplier's catalog pack size is one of the
     * variant's packs (same units) and the quantity is a whole number of them — always the case
     * for suggestions, which round up to the pack size; otherwise in pieces.
     *
     * @param  array{quantity: string}  $line
     * @param  list<array{id: string, units: string}>  $packs
     * @return array{pack_barcode_id?: string, pack_quantity?: string}
     */
    private static function pack(array $line, ?string $packSize, array $packs): array
    {
        if ($packSize === null || Decimal::compare($packSize, '1') <= 0) {
            return [];
        }
        $pack = collect($packs)->first(fn (array $p) => Decimal::compare($p['units'], $packSize) === 0);
        $count = Decimal::div((string) $line['quantity'], $packSize, 0);
        if ($pack === null || Decimal::compare(Decimal::mul($count, $packSize, 3), (string) $line['quantity']) !== 0) {
            return [];
        }

        return ['pack_barcode_id' => $pack['id'], 'pack_quantity' => $count];
    }
}
