<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Branches\Infrastructure\Models\Store;
use App\Modules\Catalog\Infrastructure\Models\Category;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplyChain;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * SC8 §1: the seasonal reorder forecast (last year's window from SQL, history fallback, the
 * `recent` method), demand events (CRUD, category scope, uplift on suggestions), settings,
 * permissions and tenant isolation.
 */
class ReorderForecastTest extends TestCase
{
    use BuildsSupplyChain, InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    private const NOW = '2027-03-01 12:00:00';

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(CarbonImmutable::parse(self::NOW));
    }

    /** A sale straight into the stock ledger at a given moment (net units sold = $quantity). */
    private function soldAt(string $storeId, ProductVariant $variant, string $quantity, string $at): void
    {
        $branchId = Store::query()->withoutGlobalScopes()->whereKey($storeId)->value('branch_id');
        DB::table('stock_movements')->insert([
            'id' => (string) Str::uuid(), 'organization_id' => $variant->organization_id, 'branch_id' => $branchId, 'store_id' => $storeId,
            'variant_id' => $variant->id, 'type' => 'sale', 'quantity' => '-'.$quantity, 'unit_cost' => '10', 'balance_after' => '0',
            'reference_type' => 'test', 'reference_id' => (string) Str::uuid(), 'created_at' => CarbonImmutable::parse($at),
        ]);
    }

    /**
     * @return array<string, array<string, mixed>>
     */
    private function rows(string $store): array
    {
        return collect($this->getJson("/api/v1/purchasing/reorder-suggestions?store_id={$store}")->assertOk()->json('data'))
            ->keyBy('variant.product_name')->all();
    }

    private function category(Organization $org, string $name, ?string $parentId = null): string
    {
        return $this->inTenant($org, fn () => Category::query()->create(['name' => $name, 'parent_id' => $parentId, 'is_active' => true])->id);
    }

    public function test_seasonal_forecast_from_last_years_window_with_history_fallback(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $newcomer = $this->stockedVariant($org, 'New Soap');
        $quiet = $this->stockedVariant($org, 'Quiet Tea');
        $pran = $this->supplier($org, 'Pran');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $juice, '10');
        foreach ([$juice, $newcomer, $quiet] as $variant) {
            $this->catalogRow($pran->id, $variant->id, ['unit_cost' => '18', 'lead_time_days' => 4, 'is_preferred' => true]);
        }
        // D = 4 lead + 3 safety + 14 coverage = 21. A year ago = now − 364 days = 2026-03-02 12:00.
        // Last year's base (30 days before that): 30 → trend 45 / 30 = 1.5.
        $this->soldAt($store, $juice, '30', '2026-02-15 10:00');
        // Last year's window [2026-03-02 12:00, 2026-03-23 12:00): 42 → 2 / day; the end is excluded.
        $this->soldAt($store, $juice, '40', '2026-03-02 12:00');
        $this->soldAt($store, $juice, '2', '2026-03-23 11:59');
        $this->soldAt($store, $juice, '100', '2026-03-23 12:00');
        // Recent 30 days: 45 → 1.5 / day.
        $this->soldAt($store, $juice, '45', '2027-02-25 09:00');
        // First sale 361 days ago (inside last year's window): under a year of history → recent.
        $this->soldAt($store, $newcomer, '50', '2026-03-05 09:00');
        $this->soldAt($store, $newcomer, '30', '2027-02-25 09:00');
        // A year of history, but nothing sold in last year's window → recent.
        $this->soldAt($store, $quiet, '5', '2026-02-10 09:00');
        $this->soldAt($store, $quiet, '30', '2027-02-25 09:00');

        $windowQueries = 0;
        DB::listen(function (QueryExecuted $q) use (&$windowQueries) {
            $windowQueries += str_contains($q->sql, 'FILTER (WHERE') && str_contains($q->sql, 'stock_movements') ? 1 : 0;
        });
        $rows = $this->rows($store);
        $this->assertSame(1, $windowQueries, 'last year is read in one grouped query for all variants');

        // Seasonal 2 × 1.5 = 3; blend max(1.5, 0.75 + 1.5) = 2.25.
        $this->assertSame(['method_used' => 'seasonal', 'recent_avg' => '1.500', 'last_year_avg' => '2.000', 'trend' => '1.500',
            'seasonal_avg' => '3.000', 'event_uplift_percent' => '0.00', 'avg_daily' => '2.250'], $rows['Mango Juice']['forecast']);
        // ceil(2.25 × 7) = 16; + ceil(2.25 × 14) = 32 → 48; on hand 10 → 38.
        $this->assertSame(['2.250', '16.000', '48.000', '38.000', '4.4'], [$rows['Mango Juice']['avg_daily'], $rows['Mango Juice']['reorder_point'],
            $rows['Mango Juice']['target'], $rows['Mango Juice']['suggested_purchase'], $rows['Mango Juice']['days_of_cover']]);

        $this->assertSame(['recent', null, '1.000'], [$rows['New Soap']['forecast']['method_used'], $rows['New Soap']['forecast']['last_year_avg'], $rows['New Soap']['avg_daily']]);
        $this->assertSame(['recent', '0.000', '1.000'], [$rows['Quiet Tea']['forecast']['method_used'], $rows['Quiet Tea']['forecast']['last_year_avg'], $rows['Quiet Tea']['avg_daily']]);

        // The `recent` method keeps the SC1 numbers: 45 / 30; ceil(45 × 7 / 30) = 11; + ceil(45 × 14 / 30) = 21.
        $this->patchJson('/api/v1/inventory/replenishment-settings', ['forecast_method' => 'recent'])->assertOk()->assertJsonPath('data.forecast_method', 'recent');
        $juiceRow = $this->rows($store)['Mango Juice'];
        $this->assertSame(['method_used' => 'recent', 'recent_avg' => '1.500', 'last_year_avg' => null, 'trend' => null,
            'seasonal_avg' => null, 'event_uplift_percent' => '0.00', 'avg_daily' => '1.500'], $juiceRow['forecast']);
        $this->assertSame(['1.500', '11.000', '32.000', '22.000', '6.7'], [$juiceRow['avg_daily'], $juiceRow['reorder_point'], $juiceRow['target'],
            $juiceRow['suggested_purchase'], $juiceRow['days_of_cover']]);
    }

    public function test_demand_events_lift_matching_categories(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant('Acme');
        ['admin' => $rivalAdmin] = $this->provisionTenant('Rival');
        $food = $this->category($org, 'Food');
        $drinks = $this->category($org, 'Drinks', $food);
        $household = $this->category($org, 'Household');
        $juice = $this->stockedVariant($org, 'Mango Juice', ['category_id' => $drinks]);
        $soap = $this->stockedVariant($org, 'Lux Soap', ['category_id' => $household]);
        $pen = $this->stockedVariant($org, 'Blue Pen');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        // D = 7 (default lead time) + 0 + 3 = 10 days: 1–10 March.
        $this->patchJson('/api/v1/inventory/replenishment-settings', ['safety_days' => 0, 'coverage_days' => 3])->assertOk();
        foreach ([$juice, $soap, $pen] as $variant) {
            $this->soldAt($store, $variant, '30', '2027-02-25 09:00'); // 1 / day, under a year of history
        }
        $event = fn (string $name, string $from, string $to, string $uplift, ?array $categories = null) => $this->postJson('/api/v1/purchasing/demand-events', [
            'name' => $name, 'starts_on' => $from, 'ends_on' => $to, 'uplift_percent' => $uplift, 'category_ids' => $categories,
        ])->assertCreated();
        $event('Eid-ul-Fitr', '2027-03-01', '2027-03-05', '100', [$food]);   // Food and below
        $event('Winter', '2027-02-20', '2027-03-02', '20');                 // every category
        $event('Durga Puja', '2027-03-09', '2027-03-20', '50', [$household]); // partly inside
        $event('Pohela Boishakh', '2027-01-01', '2027-02-28', '300');        // over before today
        // Another organization's event never applies here.
        $this->actingAsUser($rivalAdmin)->postJson('/api/v1/purchasing/demand-events', [
            'name' => 'Ramadan', 'starts_on' => '2027-03-01', 'ends_on' => '2027-03-31', 'uplift_percent' => '500',
        ])->assertCreated();
        $this->actingAsUser($admin);

        $rows = $this->rows($store);
        // Juice (Drinks under Food): 5 days × 2 (100 beats 20) + 5 × 1 → 1.5.
        $this->assertSame(['recent', '50.00', '1.500'], [$rows['Mango Juice']['forecast']['method_used'], $rows['Mango Juice']['forecast']['event_uplift_percent'], $rows['Mango Juice']['avg_daily']]);
        // ceil(1.5 × 7) = 11; + ceil(1.5 × 3) = 5 → 16.
        $this->assertSame(['11.000', '16.000'], [$rows['Mango Juice']['reorder_point'], $rows['Mango Juice']['target']]);
        // Soap (Household): 2 days × 1.2 + 2 days × 1.5 + 6 → 1.14.
        $this->assertSame(['14.00', '1.140'], [$rows['Lux Soap']['forecast']['event_uplift_percent'], $rows['Lux Soap']['avg_daily']]);
        // Pen (no category): only Winter, 2 days × 1.2 + 8 → 1.04.
        $this->assertSame(['4.00', '1.040'], [$rows['Blue Pen']['forecast']['event_uplift_percent'], $rows['Blue Pen']['avg_daily']]);

        // The `recent` method ignores events.
        $this->patchJson('/api/v1/inventory/replenishment-settings', ['forecast_method' => 'recent'])->assertOk();
        $this->assertSame(['0.00', '1.000'], [$this->rows($store)['Mango Juice']['forecast']['event_uplift_percent'], $this->rows($store)['Mango Juice']['avg_daily']]);
    }

    public function test_demand_event_crud_validation_permissions_and_isolation(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant('Acme');
        ['admin' => $rivalAdmin, 'organization' => $rivalOrg] = $this->provisionTenant('Rival');
        $food = $this->category($org, 'Food');
        $rivalCategory = $this->category($rivalOrg, 'Rival Food');
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant, [$main->id]); // purchases.view only
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$main->id]);
        $this->actingAsUser($admin);

        $payload = ['name' => 'Ramadan', 'starts_on' => '2027-03-01', 'ends_on' => '2027-03-30', 'uplift_percent' => '35.5', 'category_ids' => [$food, $food], 'notes' => 'Iftar items'];
        $id = $this->postJson('/api/v1/purchasing/demand-events', $payload)->assertCreated()
            ->assertJsonPath('data.uplift_percent', '35.50')
            ->assertJsonPath('data.category_ids', [$food])
            ->assertJsonPath('data.categories', [['id' => $food, 'name' => 'Food']])
            ->json('data.id');
        $this->assertDatabaseHas('audit_logs', ['action' => 'demand_event.created', 'subject_id' => $id]);

        $this->getJson('/api/v1/purchasing/demand-events')->assertOk()->assertJsonPath('meta.pagination.total', 1)
            ->assertJsonPath('meta.presets', ['Ramadan', 'Eid-ul-Fitr', 'Eid-ul-Adha', 'Pohela Boishakh', 'Durga Puja', 'Winter']);
        // PUT replaces: omitted categories = all.
        $this->putJson("/api/v1/purchasing/demand-events/{$id}", ['name' => 'Ramadan', 'starts_on' => '2027-03-02', 'ends_on' => '2027-03-31', 'uplift_percent' => '-20'])->assertOk()
            ->assertJsonPath('data.category_ids', null)->assertJsonPath('data.categories', null)->assertJsonPath('data.notes', null)
            ->assertJsonPath('data.starts_on', '2027-03-02')->assertJsonPath('data.uplift_percent', '-20.00');

        foreach ([
            ['uplift_percent', ['uplift_percent' => '501']], ['uplift_percent', ['uplift_percent' => '-91']], ['ends_on', ['ends_on' => '2027-02-28']],
            ['name', ['name' => '']], ['starts_on', ['starts_on' => '01/03/2027']], ['category_ids.0', ['category_ids' => ['not-a-uuid']]],
        ] as [$field, $invalid]) {
            $this->postJson('/api/v1/purchasing/demand-events', $invalid + $payload)->assertStatus(422)->assertJsonStructure(['error' => ['details' => [$field]]]);
        }
        $this->postJson('/api/v1/purchasing/demand-events', ['category_ids' => [$rivalCategory]] + $payload)->assertStatus(422)
            ->assertJsonPath('error.details.category_ids.0', 'A selected category does not exist.');

        // Read with purchases.view; write needs purchases.settings.
        $this->actingAsUser($accountant)->getJson("/api/v1/purchasing/demand-events/{$id}")->assertOk();
        $this->postJson('/api/v1/purchasing/demand-events', $payload)->assertForbidden();
        $this->putJson("/api/v1/purchasing/demand-events/{$id}", $payload)->assertForbidden();
        $this->deleteJson("/api/v1/purchasing/demand-events/{$id}")->assertForbidden();
        $this->actingAsUser($cashier)->getJson('/api/v1/purchasing/demand-events')->assertForbidden();

        // Another organization neither sees nor changes it.
        $this->actingAsUser($rivalAdmin)->getJson('/api/v1/purchasing/demand-events')->assertOk()->assertJsonPath('meta.pagination.total', 0);
        $this->getJson("/api/v1/purchasing/demand-events/{$id}")->assertNotFound();
        $this->putJson("/api/v1/purchasing/demand-events/{$id}", $payload)->assertNotFound();
        $this->deleteJson("/api/v1/purchasing/demand-events/{$id}")->assertNotFound();

        $this->actingAsUser($admin)->deleteJson("/api/v1/purchasing/demand-events/{$id}")->assertNoContent();
        $this->assertDatabaseMissing('demand_events', ['id' => $id]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'demand_event.deleted', 'subject_id' => $id]);
    }

    public function test_forecast_settings_validation(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);

        $this->patchJson('/api/v1/inventory/replenishment-settings', ['trend_min' => '0.8', 'trend_max' => '1.5'])->assertOk()
            ->assertJsonPath('data.trend_min', '0.80')->assertJsonPath('data.trend_max', '1.50')->assertJsonPath('data.forecast_method', 'seasonal');
        foreach ([['forecast_method' => 'ml'], ['trend_min' => '0.05'], ['trend_min' => '1.2'], ['trend_max' => '0.9'], ['trend_max' => '11'], ['trend_min' => '0.555']] as $invalid) {
            $this->patchJson('/api/v1/inventory/replenishment-settings', $invalid)->assertStatus(422)->assertJsonStructure(['error' => ['details' => [array_key_first($invalid)]]]);
        }
    }
}
