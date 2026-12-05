<?php

namespace App\Modules\Inventory\Application\Actions;

use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Application\Services\StoreAccess;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\StockChange;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\Inventory\Infrastructure\Models\Batch;
use App\Modules\Inventory\Infrastructure\Models\StockAssembly;
use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * SC9: kit assemblies, posted on create in one transaction (ADR: pre-built kits are ordinary
 * stocked products; selling, returns and COGS see a normal product).
 *
 * `assemble` takes the components of the kit's current bill of materials out first-expiry-
 * first-out (recalled and expired batches skipped, as the ledger does) and brings the kits in at
 * the consumed value: kit unit cost = Σ components' outbound value ÷ quantity (4 dp). A
 * batch-tracked kit gets a new batch numbered by the assembly, expiring with the earliest
 * expiring component batch consumed. `disassemble` takes kits out at their average cost (FEFO
 * when batch-tracked) and puts the components back, the kit value split by BOM weight
 * (quantity × the component's average cost in the store; by quantity when all are zero), the
 * cent rounding on the last line so the lines add up to the kit value exactly. Batch-tracked
 * components cannot be put back (DISASSEMBLY_BATCH_TRACKED).
 *
 * Stock never goes negative, whatever the store allows: every stock row involved is locked
 * (in the ledger's store|variant|batch order) before the stock is read, every shortfall is
 * reported at once (INSUFFICIENT_STOCK `details.short`), and the ledger refuses negative stock
 * for `assembly_out` as a last guard. Value moves inventory → inventory, so no journal.
 */
class PostStockAssembly
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly StoreAccess $storeAccess,
        private readonly ProductDirectory $products,
        private readonly StockLedger $ledger,
        private readonly ResolveBatch $resolveBatch,
        private readonly SequenceGenerator $sequences,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{store_id: string, kind: string, kit_variant_id: string, quantity: string, notes?: ?string}  $data
     *
     * @throws BusinessRuleViolation KIT_INVALID_PRODUCT, KIT_NO_COMPONENTS, INSUFFICIENT_STOCK, DISASSEMBLY_BATCH_TRACKED
     */
    public function __invoke(TenantUser $actor, array $data): StockAssembly
    {
        $organizationId = $this->tenant->requireOrganization();
        $store = $this->storeAccess->require($actor, $data['store_id']);
        $assemble = $data['kind'] === 'assemble';
        $quantity = Decimal::round((string) $data['quantity'], 3);
        $plan = $this->plan($organizationId, strtolower($data['kit_variant_id']), $quantity);
        if (! $assemble) {
            foreach ($plan['components'] as $c) {
                if ($c['info']['track_batches']) {
                    throw new BusinessRuleViolation('DISASSEMBLY_BATCH_TRACKED', "{$c['info']['product_name']} tracks batches, so kits containing it cannot be broken down.", ['variant_id' => $c['variant_id']]);
                }
            }
        }

        return DB::transaction(function () use ($actor, $organizationId, $store, $assemble, $quantity, $plan, $data) {
            $kit = $plan['kit'];
            $stock = $this->stock($store['id'], $this->variantsOf($plan), lock: true);
            $short = [];
            foreach ($assemble ? $plan['components'] : [['variant_id' => $kit['variant_id'], 'needed' => $quantity]] as $c) {
                $available = $stock[$c['variant_id']]['available'];
                if (Decimal::compare($available, $c['needed']) < 0) {
                    $short[] = ['variant_id' => $c['variant_id'], 'needed' => $c['needed'], 'available' => Decimal::max(Decimal::round($available, 3), '0.000')];
                }
            }
            if ($short !== []) {
                throw new BusinessRuleViolation('INSUFFICIENT_STOCK', $assemble
                    ? "Not enough components in {$store['name']} to assemble {$quantity} × {$kit['product_name']}."
                    : "Not enough {$kit['product_name']} in {$store['name']} to break down {$quantity}.", ['store_id' => $store['id'], 'short' => $short]);
            }

            $id = (string) Str::uuid7();
            $number = $this->sequences->next($organizationId, 'stock_assembly', 'ASM-');
            $reference = new StockReference('stock_assembly', $id, $number);
            [$lines, $kitBatchId, $kitUnitCost, $totalCost] = $assemble
                ? $this->assemble($store['id'], $plan, $quantity, $number, $reference)
                : $this->disassemble($store['id'], $plan, $quantity, $stock, $reference);

            $assembly = StockAssembly::query()->create([
                'id' => $id,
                'organization_id' => $organizationId,
                'branch_id' => $store['branch_id'],
                'store_id' => $store['id'],
                'number' => $number,
                'kind' => $assemble ? 'assemble' : 'disassemble',
                'kit_variant_id' => $kit['variant_id'],
                'quantity' => $quantity,
                'kit_batch_id' => $kitBatchId,
                'kit_unit_cost' => $kitUnitCost,
                'total_cost' => $totalCost,
                'notes' => filled($data['notes'] ?? null) ? $data['notes'] : null,
                'created_by' => $actor->getAuthIdentifier(),
                'posted_at' => now(),
            ]);
            foreach ($lines as $i => $line) {
                $assembly->lines()->create($line + ['organization_id' => $organizationId, 'sort' => $i]);
            }

            $this->audit->record('inventory.assembly_posted', $assembly, new: [
                'number' => $number,
                'kind' => $assembly->kind,
                'store_id' => $store['id'],
                'kit_variant_id' => $kit['variant_id'],
                'quantity' => $quantity,
                'total_cost' => $totalCost,
                'components' => count($lines),
            ]);

            return $assembly;
        });
    }

    /**
     * What an assembly would need and make, from the stock now (no locks): per component the
     * quantity needed (or put back), on hand (usable: not recalled, not expired), short and the
     * estimated cost; `max_buildable` = how many kits the stock allows (assemble: the smallest
     * on hand ÷ BOM quantity; disassemble: the kits on hand), whole kits unless the kit's unit
     * allows decimals.
     *
     * @return array<string, mixed>
     */
    public function preview(TenantUser $actor, string $storeId, string $kitVariantId, string $quantity, string $kind): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $store = $this->storeAccess->require($actor, $storeId);
        $assemble = $kind === 'assemble';
        $quantity = Decimal::round($quantity, 3);
        $plan = $this->plan($organizationId, strtolower($kitVariantId), $quantity, checkUnits: false);
        $kit = $plan['kit'];
        $stock = $this->stock($store['id'], $this->variantsOf($plan), lock: false);
        $kitStock = $stock[$kit['variant_id']];
        $wholeKits = $kit['allow_decimal'] ? 3 : 0;

        $max = null;
        $estimate = '0';
        $rows = [];
        foreach ($plan['components'] as $c) {
            $onHand = Decimal::round($stock[$c['variant_id']]['available'], 3);
            $buildable = Decimal::max(Decimal::floor(Decimal::div($onHand, $c['bom_quantity'], 6), $wholeKits), '0');
            $max = $max === null ? $buildable : Decimal::min($max, $buildable);
            $cost = Decimal::mul($c['needed'], $stock[$c['variant_id']]['average'], 8);
            $estimate = Decimal::add($estimate, $cost, 8);
            $rows[] = [
                'component_variant_id' => $c['variant_id'],
                'product_name' => $c['info']['product_name'],
                'variant_name' => $c['info']['variant_name'],
                'sku' => $c['info']['sku'],
                'unit' => $c['info']['unit_code'],
                'bom_quantity' => Decimal::round($c['bom_quantity'], 3),
                'needed' => $c['needed'],
                'on_hand' => $onHand,
                'short' => $assemble ? Decimal::max(Decimal::sub($c['needed'], $onHand, 3), '0.000') : '0.000',
                'estimated_cost' => Decimal::round($cost, 2),
            ];
        }

        $kitOnHand = Decimal::round($kitStock['available'], 3);
        if (! $assemble) {
            // Break-down: the kits' value at their average cost, split as posting would split it.
            $max = Decimal::max(Decimal::floor($kitOnHand, $wholeKits), '0');
            $estimate = Decimal::mul($quantity, $kitStock['average'], 8);
            $values = $this->split(Decimal::round($estimate, 2), $plan['components'], $stock);
            foreach ($rows as $i => $row) {
                $rows[$i]['estimated_cost'] = $values[$i];
            }
        }

        return [
            'kind' => $assemble ? 'assemble' : 'disassemble',
            'kit_variant_id' => $kit['variant_id'],
            'quantity' => $quantity,
            'kit' => [
                'variant_id' => $kit['variant_id'],
                'product_name' => $kit['product_name'],
                'variant_name' => $kit['variant_name'],
                'sku' => $kit['sku'],
                'unit' => $kit['unit_code'],
                'track_batches' => $kit['track_batches'],
                'needed' => $assemble ? '0.000' : $quantity,
                'on_hand' => $kitOnHand,
                'short' => $assemble ? '0.000' : Decimal::max(Decimal::sub($quantity, $kitOnHand, 3), '0.000'),
            ],
            'components' => $rows,
            'max_buildable' => Decimal::round((string) $max, 3),
            'estimated_total_cost' => Decimal::round($estimate, 2),
            'estimated_kit_unit_cost' => Decimal::div($estimate, $quantity, 4),
            // Break-down of batch-tracked components is refused (DISASSEMBLY_BATCH_TRACKED).
            'can_post' => $assemble
                ? array_filter($rows, fn (array $r) => ! Decimal::isZero($r['short'])) === []
                : Decimal::compare($kitOnHand, $quantity) >= 0 && array_filter($plan['components'], fn (array $c) => $c['info']['track_batches']) === [],
        ];
    }

    /**
     * Components out (FEFO), kits in at the consumed value.
     *
     * @param  array<string, mixed>  $plan
     * @return array{0: list<array<string, mixed>>, 1: ?string, 2: string, 3: string}
     */
    private function assemble(string $storeId, array $plan, string $quantity, string $number, StockReference $reference): array
    {
        $kit = $plan['kit'];
        $posted = $this->ledger->post(array_map(fn (array $c) => new StockChange(
            storeId: $storeId,
            variantId: $c['variant_id'],
            batchId: null,
            type: MovementType::AssemblyOut,
            quantity: $c['needed'],
            allocateBatches: true,
        ), $plan['components']), $reference);

        $lines = [];
        $exact = '0';
        $total = '0.00';
        $batchIds = [];
        foreach ($plan['components'] as $i => $c) {
            $value = '0';
            $allocations = [];
            foreach ($posted[$i]['allocations'] as $a) {
                $value = Decimal::add($value, Decimal::mul($a['quantity'], $a['unit_cost'], 8), 8);
                $allocations[] = ['batch_id' => $a['batch_id'], 'quantity' => $a['quantity'], 'unit_cost' => $a['unit_cost']];
                if ($a['batch_id'] !== null) {
                    $batchIds[] = $a['batch_id'];
                }
            }
            $exact = Decimal::add($exact, $value, 8);
            $total = Decimal::add($total, Decimal::round($value, 2), 2);
            $lines[] = [
                'component_variant_id' => $c['variant_id'],
                'quantity' => $c['needed'],
                'unit_cost' => $posted[$i]['unit_cost'],
                'total_cost' => Decimal::round($value, 2),
                'allocations' => $allocations,
            ];
        }

        // The kits carry exactly the consumed value, up to the ledger's 4-dp unit cost.
        $unitCost = Decimal::div($exact, $quantity, 4);
        $kitBatchId = null;
        if ($kit['track_batches']) {
            $expiry = $batchIds === [] ? null : Batch::query()->whereKey(array_values(array_unique($batchIds)))->whereNotNull('expires_on')->min('expires_on');
            $kitBatchId = ($this->resolveBatch)($kit['variant_id'], $number, $expiry === null ? null : substr((string) $expiry, 0, 10))->id;
        }
        $this->ledger->post([new StockChange($storeId, $kit['variant_id'], $kitBatchId, MovementType::AssemblyIn, $quantity, $unitCost)], $reference);

        return [$lines, $kitBatchId, $unitCost, $total];
    }

    /**
     * Kits out (FEFO) at their average cost, components back in at the kit value split by BOM weight.
     *
     * @param  array<string, mixed>  $plan
     * @param  array<string, array{available: string, average: string}>  $stock
     * @return array{0: list<array<string, mixed>>, 1: ?string, 2: string, 3: string}
     */
    private function disassemble(string $storeId, array $plan, string $quantity, array $stock, StockReference $reference): array
    {
        $kit = $plan['kit'];
        $posted = $this->ledger->post([new StockChange(
            storeId: $storeId,
            variantId: $kit['variant_id'],
            batchId: null,
            type: MovementType::AssemblyOut,
            quantity: $quantity,
            allocateBatches: true,
        )], $reference)[0];

        $exact = '0';
        foreach ($posted['allocations'] as $a) {
            $exact = Decimal::add($exact, Decimal::mul($a['quantity'], $a['unit_cost'], 8), 8);
        }
        $total = Decimal::round($exact, 2);
        $values = $this->split($total, $plan['components'], $stock);

        $lines = [];
        $changes = [];
        foreach ($plan['components'] as $i => $c) {
            $unitCost = Decimal::div($values[$i], $c['needed'], 4);
            $changes[] = new StockChange($storeId, $c['variant_id'], null, MovementType::AssemblyIn, $c['needed'], $unitCost);
            $lines[] = [
                'component_variant_id' => $c['variant_id'],
                'quantity' => $c['needed'],
                'unit_cost' => $unitCost,
                'total_cost' => $values[$i],
                'allocations' => [['batch_id' => null, 'quantity' => $c['needed'], 'unit_cost' => $unitCost]],
            ];
        }
        $this->ledger->post($changes, $reference);

        $kitBatchIds = array_values(array_unique(array_filter(array_column($posted['allocations'], 'batch_id'))));

        return [$lines, count($kitBatchIds) === 1 ? $kitBatchIds[0] : null, Decimal::div($exact, $quantity, 4), $total];
    }

    /**
     * Splits a value (2 dp) over the components by weight = quantity × the component's average
     * cost in the store (by quantity when every weight is zero); the cents left by rounding go
     * to the last line (to the largest line should that make the last one negative).
     *
     * @param  list<array<string, mixed>>  $components
     * @param  array<string, array{available: string, average: string}>  $stock
     * @return list<string>
     */
    private function split(string $total, array $components, array $stock): array
    {
        $weights = array_map(fn (array $c) => Decimal::mul($c['needed'], Decimal::max($stock[$c['variant_id']]['average'], '0'), 8), $components);
        $sum = array_reduce($weights, fn (string $s, string $w) => Decimal::add($s, $w, 8), '0');
        if (Decimal::isZero($sum)) {
            $weights = array_map(fn (array $c) => $c['needed'], $components);
            $sum = array_reduce($weights, fn (string $s, string $w) => Decimal::add($s, $w, 8), '0');
        }

        $values = [];
        $allocated = '0.00';
        $last = count($components) - 1;
        foreach ($weights as $i => $weight) {
            if ($i === $last) {
                break;
            }
            $values[$i] = Decimal::round(Decimal::div(Decimal::mul($total, $weight, 8), $sum, 8), 2);
            $allocated = Decimal::add($allocated, $values[$i], 2);
        }
        $values[$last] = Decimal::sub($total, $allocated, 2);
        if (Decimal::isNegative($values[$last])) {
            $largest = 0;
            foreach ($values as $i => $v) {
                $largest = Decimal::compare($v, $values[$largest]) > 0 ? $i : $largest;
            }
            $values[$largest] = Decimal::add($values[$largest], $values[$last], 2);
            $values[$last] = '0.00';
        }

        return $values;
    }

    /**
     * The kit and its current bill of materials, with the quantities this assembly needs.
     *
     * @return array{kit: array<string, mixed>, components: list<array{variant_id: string, bom_quantity: string, needed: string, info: array<string, mixed>}>}
     */
    private function plan(string $organizationId, string $kitVariantId, string $quantity, bool $checkUnits = true): array
    {
        $bom = $this->products->kitComponents($organizationId, $kitVariantId);
        $info = $this->products->variants($organizationId, [$kitVariantId, ...array_column($bom, 'variant_id')]);
        $kit = $info[$kitVariantId] ?? throw ValidationException::withMessages(['kit_variant_id' => ['This product does not exist.']]);
        if ($bom === []) {
            throw new BusinessRuleViolation('KIT_NO_COMPONENTS', "{$kit['product_name']} has no kit components.", ['variant_id' => $kitVariantId]);
        }

        $errors = [];
        if ($checkUnits && ! $kit['allow_decimal'] && ! Decimal::isWhole($quantity)) {
            $errors['quantity'] = [__(':product is counted in whole units (:unit).', ['product' => $kit['product_name'], 'unit' => $kit['unit_code']])];
        }
        $components = [];
        foreach ([$kit, ...array_map(fn (array $c) => $info[$c['variant_id']], $bom)] as $variant) {
            if (! $variant['track_stock'] || $variant['track_serials']) {
                throw new BusinessRuleViolation('KIT_INVALID_PRODUCT', "{$variant['product_name']} cannot be part of a kit: kits and their components must be stocked products without serial numbers.", ['variant_id' => $variant['variant_id']]);
            }
        }
        foreach ($bom as $c) {
            $needed = Decimal::mul($c['quantity'], $quantity, 3);
            $variant = $info[$c['variant_id']];
            if ($checkUnits && ! $variant['allow_decimal'] && ! Decimal::isWhole($needed)) {
                $errors['quantity'] = [__(':quantity kits need :needed :unit of :product, which is counted in whole units.', ['quantity' => $quantity, 'needed' => $needed, 'unit' => $variant['unit_code'], 'product' => $variant['product_name']])];
            }
            $components[] = ['variant_id' => $c['variant_id'], 'bom_quantity' => $c['quantity'], 'needed' => $needed, 'info' => $variant];
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return ['kit' => $kit, 'components' => $components];
    }

    /**
     * @param  array<string, mixed>  $plan
     * @return array<string, array<string, mixed>> variant info of the kit and its components
     */
    private function variantsOf(array $plan): array
    {
        $variants = [$plan['kit']['variant_id'] => $plan['kit']];
        foreach ($plan['components'] as $c) {
            $variants[$c['variant_id']] = $c['info'];
        }

        return $variants;
    }

    /**
     * Usable stock and its average cost per variant in a store, read the way the ledger takes
     * stock out: batch-tracked variants from their batches that are not recalled with a sales
     * block and not expired (positive rows only), other variants from their unbatched row. With
     * `$lock` every stock row of the variants is locked first, in the ledger's lock order
     * (store|variant|batch, the unbatched row first), so posting cannot deadlock with it.
     *
     * @param  array<string, array<string, mixed>>  $variants
     * @return array<string, array{available: string, average: string}>
     */
    private function stock(string $storeId, array $variants, bool $lock): array
    {
        $ids = array_keys($variants);
        sort($ids, SORT_STRING);
        $today = now()->toDateString();
        $result = [];
        foreach ($ids as $id) {
            $levels = StockLevel::query()->where('store_id', $storeId)->where('variant_id', $id)
                ->orderByRaw('batch_id NULLS FIRST')
                ->when($lock, fn ($q) => $q->lockForUpdate())
                ->get(['id', 'batch_id', 'quantity', 'average_cost']);

            if (! $variants[$id]['track_batches']) {
                $level = $levels->firstWhere('batch_id', null);
                $result[$id] = ['available' => (string) ($level->quantity ?? '0'), 'average' => (string) ($level->average_cost ?? '0')];

                continue;
            }

            $batches = Batch::query()->whereKey($levels->pluck('batch_id')->filter()->values()->all())->get(['id', 'expires_on', 'recall_blocks_sales'])->keyBy('id');
            $quantity = '0';
            $value = '0';
            foreach ($levels as $level) {
                $batch = $level->batch_id === null ? null : $batches->get($level->batch_id);
                if ($batch === null || Decimal::compare($level->quantity, '0') <= 0 || $batch->recall_blocks_sales
                    || ($batch->expires_on !== null && $batch->expires_on->toDateString() < $today)) {
                    continue;
                }
                $quantity = Decimal::add($quantity, $level->quantity, 3);
                $value = Decimal::add($value, Decimal::mul($level->quantity, $level->average_cost, 8), 8);
            }
            $result[$id] = ['available' => $quantity, 'average' => Decimal::isZero($quantity) ? '0' : Decimal::div($value, $quantity, 4)];
        }

        return $result;
    }
}
