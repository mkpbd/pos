<?php

namespace App\Modules\Inventory\Infrastructure\Ledger;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Application\Events\StockBecameAvailable;
use App\Modules\Inventory\Application\Events\StockFellBelowReorderLevel;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\StockChange;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\Inventory\Infrastructure\Models\Batch;
use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\Inventory\Infrastructure\Models\StockMovement;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Shared\Application\Support\StaffActor;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use LogicException;

/**
 * Concurrency model:
 *  1. All affected stock_levels rows are locked with SELECT … FOR UPDATE, always in the
 *     same (store, variant, batch) order, so two transactions can never wait on each other
 *     in a cycle (no deadlocks). A batch allocation locks all batch rows of its store ×
 *     variant at that position, in batch order, before choosing batches.
 *  2. The quantity check happens after the lock, so two sales of the last unit cannot both
 *     succeed: the second waits for the first to commit and then sees the reduced quantity.
 *  3. Level update and ledger row are written in the caller's transaction.
 *
 * Valuation is weighted average cost per stock level: inbound movements blend their unit
 * cost into the average; outbound movements leave at the current average (or at an explicit
 * cost, e.g. a purchase return at the original receipt cost).
 */
class EloquentStockLedger implements StockLedger
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
        private readonly ProductDirectory $products,
    ) {}

    public function post(array $changes, StockReference $reference): array
    {
        if (DB::transactionLevel() === 0) {
            throw new LogicException('Stock can only be posted inside a database transaction.');
        }
        if ($changes === []) {
            return [];
        }

        $organizationId = $this->tenant->requireOrganization();
        $stores = $this->stores($organizationId, $changes);
        $variants = $this->products->variants($organizationId, array_map(fn (StockChange $c) => $c->variantId, $changes));

        $order = array_keys($changes);
        usort($order, fn (int $a, int $b) => strcmp($changes[$a]->lockKey(), $changes[$b]->lockKey()) ?: $a <=> $b);

        $results = array_fill(0, count($changes), null);
        $totalsBefore = [];
        $now = now();

        foreach ($order as $index) {
            $change = $changes[$index];
            $variant = $variants[$change->variantId] ?? throw new BusinessRuleViolation('UNKNOWN_PRODUCT', 'A product in this document does not exist.', ['variant_id' => $change->variantId]);
            if (! $variant['track_stock']) {
                continue;
            }

            $store = $stores[$change->storeId];
            $pairKey = $change->storeId.'|'.$change->variantId;
            $totalsBefore[$pairKey] ??= [$store, $variant, $this->storeTotal($change->storeId, $change->variantId)];

            if ($change->batchId !== null && in_array($change->type, [MovementType::Sale, MovementType::OnlineOrder], true)) {
                $this->assertNotRecalled($change->batchId);
            }

            $pieces = $change->allocateBatches && $variant['track_batches']
                ? $this->allocate($store, $variant, $change)
                : [$change->withBatch($change->batchId, $change->quantity)];

            $allocations = [];
            foreach ($pieces as $piece) {
                $allocations[] = $this->apply($organizationId, $store, $variant, $piece, $reference, $now);
            }

            $results[$index] = [
                'movement_id' => $allocations[0]['movement_id'],
                'unit_cost' => $this->weightedCost($allocations),
                'balance_after' => $allocations[array_key_last($allocations)]['balance_after'],
                'allocations' => array_map(fn (array $a) => array_diff_key($a, ['balance_after' => true]), $allocations),
            ];
        }

        $this->detectReorderCrossings($organizationId, $totalsBefore);

        return $results;
    }

    /**
     * Locks one level row, applies the change and writes its ledger movement.
     *
     * @param  array<string, mixed>  $store
     * @param  array<string, mixed>  $variant
     * @return array{batch_id: ?string, quantity: string, unit_cost: string, movement_id: string, balance_after: string}
     */
    private function apply(string $organizationId, array $store, array $variant, StockChange $change, StockReference $reference, Carbon $now): array
    {
        $level = $this->lockLevel($organizationId, $store['branch_id'], $change);
        $signed = $change->signedQuantity();
        $newQuantity = Decimal::add($level->quantity, $signed, 3);

        if ($change->type->isInbound()) {
            $cost = Decimal::round((string) $change->unitCost, 4);
            $newAverage = Decimal::compare($level->quantity, '0') <= 0
                ? $cost
                : Decimal::div(
                    Decimal::add(Decimal::mul($level->quantity, $level->average_cost, 8), Decimal::mul($signed, $cost, 8), 8),
                    $newQuantity,
                    4,
                );
        } else {
            if (Decimal::isNegative($newQuantity) && (! $store['allow_negative_stock'] || $change->type->forbidsNegativeStock())) {
                throw $this->insufficient($store, $variant, $change, $level->quantity);
            }
            $cost = $change->unitCost !== null ? Decimal::round($change->unitCost, 4) : $level->average_cost;
            $newAverage = $level->average_cost;
        }

        StockLevel::query()->whereKey($level->id)->update([
            'quantity' => $newQuantity,
            'average_cost' => $newAverage,
            'updated_at' => $now,
        ]);

        $movement = StockMovement::query()->create([
            'organization_id' => $organizationId,
            'branch_id' => $store['branch_id'],
            'store_id' => $change->storeId,
            'variant_id' => $change->variantId,
            'batch_id' => $change->batchId,
            'type' => $change->type,
            'quantity' => $signed,
            'unit_cost' => $cost,
            'balance_after' => $newQuantity,
            'average_cost_after' => $newAverage,
            'reference_type' => $reference->type,
            'reference_id' => $reference->id,
            'reference_number' => $reference->number,
            'created_by' => StaffActor::id(),
            'created_at' => $now,
        ]);

        return [
            'batch_id' => $change->batchId,
            'quantity' => Decimal::round($change->quantity, 3),
            'unit_cost' => $cost,
            'movement_id' => $movement->id,
            'balance_after' => $newQuantity,
        ];
    }

    /**
     * First-expiry-first-out split of an outbound change over the store's batches.
     * Expired batches and batches recalled with a sales block (SC6) are never picked. When
     * negative stock is allowed, a shortfall is booked on the last batch used (or the newest
     * batch that is not blocked, or untracked stock).
     *
     * @param  array<string, mixed>  $store
     * @param  array<string, mixed>  $variant
     * @return list<StockChange>
     */
    private function allocate(array $store, array $variant, StockChange $change): array
    {
        $levels = StockLevel::query()
            ->where('store_id', $change->storeId)
            ->where('variant_id', $change->variantId)
            ->whereNotNull('batch_id')
            ->orderBy('batch_id')
            ->lockForUpdate()
            ->get();
        $batches = Batch::query()->whereKey($levels->pluck('batch_id')->all())->get()->keyBy('id');
        $today = now()->toDateString();

        $candidates = $levels
            ->map(fn (StockLevel $l) => ['level' => $l, 'batch' => $batches[$l->batch_id]])
            ->sort(fn (array $a, array $b) => [$a['batch']->expires_on === null, $a['batch']->expires_on?->toDateString(), $a['batch']->batch_number]
                <=> [$b['batch']->expires_on === null, $b['batch']->expires_on?->toDateString(), $b['batch']->batch_number])
            ->values();
        $usable = $candidates->filter(fn (array $c) => Decimal::compare($c['level']->quantity, '0') > 0
            && ! $c['batch']->recall_blocks_sales
            && ($c['batch']->expires_on === null || $c['batch']->expires_on->toDateString() >= $today));

        $remaining = Decimal::round($change->quantity, 3);
        $pieces = [];
        foreach ($usable as $candidate) {
            if (Decimal::compare($remaining, '0') <= 0) {
                break;
            }
            $take = Decimal::compare($candidate['level']->quantity, $remaining) < 0 ? Decimal::round($candidate['level']->quantity, 3) : $remaining;
            $pieces[] = [$candidate['batch']->id, $take];
            $remaining = Decimal::sub($remaining, $take, 3);
        }

        if (Decimal::compare($remaining, '0') > 0) {
            if (! $store['allow_negative_stock'] || $change->type->forbidsNegativeStock()) {
                $available = $usable->reduce(fn (string $sum, array $c) => Decimal::add($sum, $c['level']->quantity, 3), '0.000');
                throw $this->insufficient($store, $variant, $change, $available);
            }
            if ($pieces !== []) {
                $last = array_key_last($pieces);
                $pieces[$last][1] = Decimal::add($pieces[$last][1], $remaining, 3);
            } else {
                $pieces[] = [$candidates->reject(fn (array $c) => $c['batch']->recall_blocks_sales)->last()['batch']->id ?? null, $remaining];
            }
        }

        return array_map(fn (array $p) => $change->withBatch($p[0], $p[1]), $pieces);
    }

    /** SC6: a sale may not name a batch recalled with a sales block. */
    private function assertNotRecalled(string $batchId): void
    {
        $batch = Batch::query()->whereKey($batchId)->first(['id', 'batch_number', 'recall_blocks_sales']);
        if ($batch !== null && $batch->recall_blocks_sales) {
            throw new BusinessRuleViolation('BATCH_RECALLED', "Batch {$batch->batch_number} has been recalled and cannot be sold.", ['batch_id' => $batch->id]);
        }
    }

    /**
     * @param  array<string, mixed>  $store
     * @param  array<string, mixed>  $variant
     */
    private function insufficient(array $store, array $variant, StockChange $change, string $available): BusinessRuleViolation
    {
        return new BusinessRuleViolation('INSUFFICIENT_STOCK', "Not enough stock of {$variant['product_name']} ({$variant['sku']}) in {$store['name']}.", [
            'variant_id' => $change->variantId,
            'sku' => $variant['sku'],
            'store_id' => $change->storeId,
            'batch_id' => $change->batchId,
            'available' => Decimal::round($available, 3),
            'requested' => Decimal::round($change->quantity, 3),
        ]);
    }

    /**
     * @param  list<array{quantity: string, unit_cost: string}>  $allocations
     */
    private function weightedCost(array $allocations): string
    {
        if (count($allocations) === 1) {
            return $allocations[0]['unit_cost'];
        }

        $quantity = '0';
        $value = '0';
        foreach ($allocations as $a) {
            $quantity = Decimal::add($quantity, $a['quantity'], 3);
            $value = Decimal::add($value, Decimal::mul($a['quantity'], $a['unit_cost'], 8), 8);
        }

        return Decimal::div($value, $quantity, 4);
    }

    /**
     * @param  list<StockChange>  $changes
     * @return array<string, array{id: string, name: string, branch_id: string, allow_negative_stock: bool}>
     */
    private function stores(string $organizationId, array $changes): array
    {
        $stores = [];
        foreach (array_unique(array_map(fn (StockChange $c) => $c->storeId, $changes)) as $storeId) {
            $store = $this->branches->store($storeId, $organizationId);
            if ($store === null || ! $store['is_active'] || ! $store['branch_is_active']) {
                throw new BusinessRuleViolation('STORE_INACTIVE', 'The selected store does not exist or is inactive.', ['store_id' => $storeId]);
            }
            $stores[$storeId] = $store;
        }

        return $stores;
    }

    /**
     * Creates the level row on first use, then locks it.
     */
    private function lockLevel(string $organizationId, string $branchId, StockChange $change): StockLevel
    {
        StockLevel::query()->insertOrIgnore([
            'id' => (string) Str::uuid7(),
            'organization_id' => $organizationId,
            'branch_id' => $branchId,
            'store_id' => $change->storeId,
            'variant_id' => $change->variantId,
            'batch_id' => $change->batchId,
            'quantity' => '0',
            'average_cost' => '0',
            'updated_at' => now(),
        ]);

        return StockLevel::query()
            ->where('store_id', $change->storeId)
            ->where('variant_id', $change->variantId)
            ->when($change->batchId, fn ($q, $batchId) => $q->where('batch_id', $batchId), fn ($q) => $q->whereNull('batch_id'))
            ->lockForUpdate()
            ->firstOrFail();
    }

    private function storeTotal(string $storeId, string $variantId): string
    {
        return array_reduce(
            StockLevel::query()->where('store_id', $storeId)->where('variant_id', $variantId)->pluck('quantity')->all(),
            fn (string $sum, string $q) => Decimal::add($sum, $q, 3),
            '0.000',
        );
    }

    /**
     * @param  array<string, array{0: array<string, mixed>, 1: array<string, mixed>, 2: string}>  $totalsBefore
     */
    private function detectReorderCrossings(string $organizationId, array $totalsBefore): void
    {
        /** @var array<string, array{store: array<string, mixed>, variant_ids: list<string>}> $available */
        $available = [];
        foreach ($totalsBefore as [$store, $variant, $before]) {
            $after = $this->storeTotal($store['id'], $variant['variant_id']);

            // P1a: back in stock (none or less before, some now).
            if (Decimal::compare($before, '0') <= 0 && Decimal::compare($after, '0') > 0) {
                $available[$store['id']]['store'] = $store;
                $available[$store['id']]['variant_ids'][] = $variant['variant_id'];
            }

            $reorder = (string) $variant['reorder_level'];
            if (Decimal::compare($reorder, '0') <= 0) {
                continue; // reorder level 0 = alerts off
            }

            if (Decimal::compare($before, $reorder) > 0 && Decimal::compare($after, $reorder) <= 0) {
                event(new StockFellBelowReorderLevel($organizationId, $store['branch_id'], $store['id'], $variant['variant_id'], $after, Decimal::round($reorder, 3)));
            }
        }

        foreach ($available as $storeId => $entry) {
            event(new StockBecameAvailable($organizationId, $entry['store']['branch_id'], $storeId, $entry['variant_ids']));
        }
    }
}
