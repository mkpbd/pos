<?php

namespace App\Modules\Reports\Tests\Feature;

use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplierBills;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplyChain;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC4a: payables aged by due date from the bill-by-bill allocations; per supplier the net
 * (open bills − advance) equals the supplier_dues outstanding.
 */
class PayablesAgingTest extends TestCase
{
    use BuildsSupplierBills, BuildsSupplyChain, InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    public function test_buckets_by_due_date_advances_bills_mode_branch_scope_and_net_equals_supplier_dues(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-20 06:00:00', 'UTC')); // 12:00 in Dhaka
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $north = $this->createBranch($org, 'NORTH');
        $northStore = $this->inTenant($org, fn () => DB::table('stores')->where('branch_id', $north->id)->value('id'));
        $pran = $this->supplier($org, 'Pran', ['opening_balance' => '25']);   // due today: not due yet
        $akij = $this->supplier($org, 'Akij', ['opening_balance' => '-40']);  // an opening advance
        $variant = $this->stockedVariant($org);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $soon = $this->bill($pran->id, $store, $variant->id, '60', '2026-11-10', '2026-11-25');     // not due
        $late = $this->bill($pran->id, $store, $variant->id, '100', '2026-10-01', '2026-11-01');    // 19 days
        $older = $this->bill($pran->id, $store, $variant->id, '40', '2026-08-15', '2026-09-15');    // 66 days
        $oldest = $this->bill($pran->id, $store, $variant->id, '30', '2026-06-01', '2026-07-01');   // 142 days
        $mid = $this->bill($pran->id, $store, $variant->id, '50', '2026-09-10', '2026-10-10');      // 41 days
        $northBill = $this->bill($pran->id, $northStore, $variant->id, '70', '2026-11-15', '2026-12-15');
        // 100 settles the oldest due first: 30 (07-01), 40 (09-15), 30 of 50 (10-10); 15 more is an advance.
        $this->pay($pran->id, $branch->id, '100', '2026-11-20')->assertCreated();
        $this->pay($pran->id, $branch->id, '15', '2026-11-20', ['auto_allocate' => false])->assertCreated();

        $rows = collect($this->report('payables_aging')->assertOk()->json('data'))->keyBy('supplier');
        $this->assertSame(['not_due' => '155.00', 'days_1_30' => '100.00', 'days_31_60' => '20.00', 'days_61_90' => '0.00', 'days_over_90' => '0.00',
            'open_total' => '275.00', 'advance' => '15.00', 'net' => '260.00'],
            array_intersect_key($rows['Pran'], array_flip(['not_due', 'days_1_30', 'days_31_60', 'days_61_90', 'days_over_90', 'open_total', 'advance', 'net'])));
        $this->assertSame(['0.00', '40.00', '-40.00'], [$rows['Akij']['open_total'], $rows['Akij']['advance'], $rows['Akij']['net']]);
        $this->assertSame('220.00', $this->report('payables_aging')->json('meta.totals.net'));

        // Net per supplier = supplier_dues outstanding (every branch, and one branch).
        $dues = fn (array $params = []) => collect($this->report('supplier_dues', $params)->assertOk()->json('data'))->pluck('outstanding', 'supplier')->all();
        $this->assertEquals($dues(), $rows->map(fn (array $r) => $r['net'])->all());
        $northRows = collect($this->report('payables_aging', ['branch_id' => $north->id])->json('data'))->keyBy('supplier');
        $this->assertSame(['Pran'], $northRows->keys()->all());
        $this->assertSame(['70.00', '0.00', '70.00'], [$northRows['Pran']['not_due'], $northRows['Pran']['advance'], $northRows['Pran']['net']]);
        $this->assertEquals($dues(['branch_id' => $north->id]), $northRows->map(fn (array $r) => $r['net'])->all());

        // Every open bill, oldest due first, with its bucket.
        $bills = $this->report('payables_aging', ['show' => 'bills', 'supplier_id' => $pran->id])->assertOk()->json('data');
        $this->assertSame(['Receipt '.$mid['number'], 'Receipt '.$late['number'], 'Opening balance', 'Receipt '.$soon['number'], 'Receipt '.$northBill['number']], array_column($bills, 'document'));
        $this->assertSame(['31–60 days', '1–30 days', 'Not due yet', 'Not due yet', 'Not due yet'], array_column($bills, 'bucket'));
        $this->assertSame([41, 19, 0, 0, 0], array_column($bills, 'days_overdue'));
        $this->assertSame(['50.00', '30.00', '20.00'], [$bills[0]['amount'], $bills[0]['paid'], $bills[0]['open']]);
        $this->assertNotContains('Receipt '.$older['number'], array_column($bills, 'document'));
        $this->assertNotContains('Receipt '.$oldest['number'], array_column($bills, 'document'));

        // reports.financial: the inventory manager (reports.view only) cannot run it; the accountant can.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::InventoryManager, [$branch->id]));
        $this->report('payables_aging')->assertForbidden();
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]));
        $this->report('payables_aging')->assertOk();

        // Another organization sees none of it.
        ['admin' => $rivalAdmin] = $this->provisionTenant('Rival');
        $this->actingAsUser($rivalAdmin);
        $this->assertSame([], $this->report('payables_aging')->assertOk()->json('data'));
    }

    /**
     * @param  array<string, string>  $params
     */
    private function report(string $key, array $params = []): TestResponse
    {
        return $this->getJson('/api/v1/reports/'.$key.($params === [] ? '' : '?'.http_build_query($params)));
    }
}
