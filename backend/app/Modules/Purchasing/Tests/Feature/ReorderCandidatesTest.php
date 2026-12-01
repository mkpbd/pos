<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Branches\Infrastructure\Models\Store;
use App\Modules\Catalog\Application\Contracts\CatalogDirectory;
use App\Modules\Catalog\Infrastructure\Models\Category;
use App\Modules\Inventory\Application\Contracts\ReplenishmentData;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Purchasing\Application\Queries\ReorderSuggestions;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplyChain;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * H2b: reorder suggestions computed only for the SQL candidates (ReorderSuggestions::candidates)
 * are exactly those of the full path over every variant of the store — on a varied fixture
 * (rules with min / max and inactive rules, reorder levels, velocity only, last year's season
 * with the trend clamp, demand events with category scope and a negative uplift, preferred
 * suppliers with long lead times, packs and minimum orders, on order, in transit, negative
 * stock, decimal units, inactive and untracked products, a source store), for both forecast
 * methods, and the candidates leave variants out.
 */
class ReorderCandidatesTest extends TestCase
{
    use BuildsSupplyChain, InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    private const NOW = '2027-03-01 12:00:00';

    /** A sales-ledger movement straight into the ledger (negative = sold, positive = returned). */
    private function movement(string $storeId, ProductVariant $variant, string $quantity, string $at, string $type = 'sale'): void
    {
        DB::table('stock_movements')->insert([
            'id' => (string) Str::uuid(), 'organization_id' => $variant->organization_id, 'branch_id' => $this->branchOf($storeId), 'store_id' => $storeId,
            'variant_id' => $variant->id, 'type' => $type, 'quantity' => $quantity, 'unit_cost' => '10', 'balance_after' => '0',
            'reference_type' => 'test', 'reference_id' => (string) Str::uuid(), 'created_at' => CarbonImmutable::parse($at),
        ]);
    }

    private function level(string $storeId, ProductVariant $variant, string $quantity): void
    {
        DB::table('stock_levels')->insert(['id' => (string) Str::uuid(), 'organization_id' => $variant->organization_id, 'branch_id' => $this->branchOf($storeId),
            'store_id' => $storeId, 'variant_id' => $variant->id, 'quantity' => $quantity, 'average_cost' => '10', 'updated_at' => now()]);
    }

    private function rule(string $storeId, ProductVariant $variant, string $min, ?string $max, bool $active = true): void
    {
        DB::table('stock_reorder_rules')->insert(['id' => (string) Str::uuid(), 'organization_id' => $variant->organization_id, 'branch_id' => $this->branchOf($storeId),
            'store_id' => $storeId, 'variant_id' => $variant->id, 'min_qty' => $min, 'max_qty' => $max, 'is_active' => $active, 'created_at' => now(), 'updated_at' => now()]);
    }

    private function branchOf(string $storeId): string
    {
        return Store::query()->withoutGlobalScopes()->whereKey($storeId)->value('branch_id');
    }

    /** The full path: every variant of the store goes through the calculator. */
    private function fullPath(): ReorderSuggestions
    {
        return new class(app(ReplenishmentData::class), app(ProductDirectory::class), app(SupplierDirectory::class), app(BranchDirectory::class), app(CatalogDirectory::class)) extends ReorderSuggestions
        {
            protected function candidates(string $organizationId, string $storeId, CarbonImmutable $now, CarbonImmutable $since, array $settings, ?array $variantIds = null): ?array
            {
                return null;
            }
        };
    }

    private function category(Organization $org, string $name): string
    {
        return $this->inTenant($org, fn () => Category::query()->create(['name' => $name, 'is_active' => true])->id);
    }

    public function test_candidate_path_returns_exactly_the_full_path_suggestions(): void
    {
        $this->travelTo(CarbonImmutable::parse(self::NOW));
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $store = $this->mainStoreId($org);
        $warehouseBranch = $this->createBranch($org, 'WH');
        $warehouse = $this->inTenant($org, fn () => Store::query()->where('branch_id', $warehouseBranch->id)->firstOrFail()->id);
        $this->actingAsUser($admin);
        $fresh = $this->category($org, 'Fresh');
        $pran = $this->supplier($org, 'Pran');
        $this->patchJson('/api/v1/inventory/replenishment-settings', ['trend_max' => '1.50'])->assertOk();

        // 64 variants over every combination that moves the reorder point or `available`.
        mt_srand(20261201);
        $pick = fn (array $values) => $values[mt_rand(0, count($values) - 1)];
        $variants = [];
        for ($i = 0; $i < 64; $i++) {
            $variant = $this->stockedVariant($org, sprintf('Item %02d', $i), $i % 5 === 0 ? ['category_id' => $fresh] : [],
                reorderLevel: $pick(['0', '0', '5', '20']), decimalUnit: $i % 7 === 0);
            $variants[] = $variant;
            $onHand = $pick([null, '-3', '0', '2.5', '4', '9', '12', '30', '80']);
            if ($onHand !== null) {
                $this->level($store, $variant, $onHand);
            }
            match ($pick(['none', 'none', 'min', 'minmax', 'inactive'])) {
                'min' => $this->rule($store, $variant, $pick(['0', '6', '15']), null),
                'minmax' => $this->rule($store, $variant, $pick(['4', '10']), $pick(['10', '40'])),
                'inactive' => $this->rule($store, $variant, '50', '90', active: false),
                default => null,
            };
            // Recent 30 days: sales, sometimes a return.
            for ($n = mt_rand(0, 3); $n > 0; $n--) {
                $this->movement($store, $variant, '-'.$pick(['1', '4', '15', '40']), '2027-02-'.sprintf('%02d', 5 + $n * 5).' 10:00');
            }
            if (mt_rand(0, 4) === 0) {
                $this->movement($store, $variant, $pick(['2', '30']), '2027-02-27 10:00', 'sale_return');
            }
            // Last year: history, the base before the window and the season (up to 21 + 3 + 14 days).
            if (mt_rand(0, 2) > 0) {
                $this->movement($store, $variant, '-1', '2026-01-05 10:00');
                $this->movement($store, $variant, '-'.$pick(['1', '3', '10']), '2026-02-20 10:00');
                $this->movement($store, $variant, '-'.$pick(['5', '60', '200']), $pick(['2026-03-04 10:00', '2026-03-20 10:00', '2026-04-05 10:00']));
                if (mt_rand(0, 3) === 0) {
                    $this->movement($store, $variant, $pick(['5', '50']), '2026-03-06 10:00', 'sale_return');
                }
            }
            $lead = $pick([null, 2, 7, 21]);
            if ($lead !== null) {
                $this->catalogRow($pran->id, $variant->id, ['unit_cost' => '9', 'lead_time_days' => $lead, 'is_preferred' => true,
                    'pack_size' => $pick(['1', '6', '24']), 'min_order_qty' => $pick([null, '10'])]);
            }
        }
        // Not tracked, inactive: never suggested.
        $service = $this->sellable($org, 'Delivery fee', '50', ['service' => true]);
        $inactive = $this->stockedVariant($org, 'Old stock', ['is_active' => false], reorderLevel: '20');
        foreach ([$service, $inactive] as $variant) {
            $this->movement($store, $variant, '-30', '2027-02-20 10:00');
        }
        // Outside the full path's selection (no rule, level, recent sales or negative stock), though
        // the season alone would suggest an order for the second.
        $shelf = $this->stockedVariant($org, 'Shelf only');
        $this->level($store, $shelf, '0');
        $lastSeason = $this->stockedVariant($org, 'Last season');
        $this->movement($store, $lastSeason, '-1', '2026-01-05 10:00');
        $this->movement($store, $lastSeason, '-80', '2026-03-04 10:00');
        // On order, in transit (stock moves from the warehouse), and warehouse stock to spare.
        $order = $this->postJson('/api/v1/purchasing/orders', ['supplier_id' => $pran->id, 'store_id' => $store, 'order_date' => '2027-03-01',
            'lines' => [['variant_id' => $variants[1]->id, 'quantity' => '25', 'unit_cost' => '9'], ['variant_id' => $variants[2]->id, 'quantity' => '3', 'unit_cost' => '9']]])
            ->assertCreated()->json('data.id');
        $this->postJson("/api/v1/purchasing/orders/{$order}/place")->assertOk();
        foreach ([3, 4, 5, 6] as $i) {
            $this->stockUp($warehouse, $variants[$i], '40');
        }
        $this->postJson('/api/v1/inventory/transfers', ['from_store_id' => $warehouse, 'to_store_id' => $store,
            'lines' => [['variant_id' => $variants[3]->id, 'quantity' => '12'], ['variant_id' => $variants[4]->id, 'quantity' => '2']]])->assertCreated();
        // Demand events: a category event, a shop-wide one with a negative uplift, one already over.
        foreach ([['Eid', '2027-03-05', '2027-03-15', '200', [$fresh]], ['Quiet', '2027-03-01', '2027-03-20', '-20', null], ['Past', '2027-01-01', '2027-02-27', '500', null]] as [$name, $from, $to, $uplift, $categories]) {
            $this->postJson('/api/v1/purchasing/demand-events', ['name' => $name, 'starts_on' => $from, 'ends_on' => $to, 'uplift_percent' => $uplift, 'category_ids' => $categories])->assertCreated();
        }

        $recorded = [];
        $candidatePath = new class(app(ReplenishmentData::class), app(ProductDirectory::class), app(SupplierDirectory::class), app(BranchDirectory::class), app(CatalogDirectory::class)) extends ReorderSuggestions
        {
            /** @var list<array<string, array<string, mixed>>> */
            public array $inputs = [];

            protected function candidates(string $organizationId, string $storeId, CarbonImmutable $now, CarbonImmutable $since, array $settings, ?array $variantIds = null): ?array
            {
                $inputs = parent::candidates($organizationId, $storeId, $now, $since, $settings, $variantIds);
                if ($variantIds === null) {
                    $this->inputs[] = $inputs ?? [];
                }

                return $inputs;
            }
        };
        $inputs = app(ReplenishmentData::class)->storeInputs($org->id, $store, CarbonImmutable::now()->subDays(30));

        foreach (['seasonal', 'recent'] as $method) {
            $this->patchJson('/api/v1/inventory/replenishment-settings', ['forecast_method' => $method, 'source_store_id' => null])->assertOk();
            foreach ([null, $warehouse] as $source) {
                $this->patchJson('/api/v1/inventory/replenishment-settings', ['source_store_id' => $source])->assertOk();
                foreach ([[], ['only' => 'transfer'], ['search' => 'Item 1']] as $filters) {
                    $expected = $this->fullPath()->forStore($org->id, $store, $filters);
                    $this->assertSame($expected, $candidatePath->forStore($org->id, $store, $filters), "{$method}, source ".($source === null ? 'none' : 'warehouse').', '.json_encode($filters));
                }
                $recorded[$method][$source === null ? 'none' : 'warehouse'] = $expected = $this->fullPath()->forStore($org->id, $store);
                $this->assertNotSame([], $expected['rows']);
                // `variant_ids` (the low-stock report): the full path's rows of those variants, also
                // for variants the full path never selects (stock only, last year's sales only).
                $some = array_map(fn (ProductVariant $v) => $v->id, array_filter($variants, fn (ProductVariant $v, int $i) => $i % 3 === 0, ARRAY_FILTER_USE_BOTH));
                $this->assertSame(array_values(array_filter($expected['rows'], fn (array $r) => in_array($r['variant']['id'], $some, true))),
                    $candidatePath->forStore($org->id, $store, ['variant_ids' => [...$some, $service->id, $inactive->id, $shelf->id, $lastSeason->id]])['rows']);
            }
        }

        // The fixture exercises what it should: seasonal and event-lifted rows, transfers, a
        // clamped trend; and the candidates are a strict subset of the store's variants.
        $seasonal = collect($recorded['seasonal']['warehouse']['rows']);
        $this->assertTrue($seasonal->contains(fn (array $r) => $r['forecast']['method_used'] === 'seasonal'));
        $this->assertTrue($seasonal->contains(fn (array $r) => $r['forecast']['trend'] === '1.500'));
        $this->assertTrue($seasonal->contains(fn (array $r) => $r['forecast']['event_uplift_percent'] !== '0.00'));
        $this->assertTrue($seasonal->contains(fn (array $r) => $r['suggested_transfer'] !== '0.000'));
        $this->assertNotEquals(collect($recorded['recent']['none']['rows'])->pluck('variant.id')->all(), $seasonal->pluck('variant.id')->all());
        // The candidates' inputs are those of the full selection, and leave variants out.
        foreach ($candidatePath->inputs as $candidates) {
            $this->assertNotSame([], $candidates);
            $this->assertLessThan(count($inputs), count($candidates));
            $full = array_intersect_key($inputs, $candidates);
            ksort($full);
            ksort($candidates);
            $this->assertSame($full, $candidates);
        }
    }
}
