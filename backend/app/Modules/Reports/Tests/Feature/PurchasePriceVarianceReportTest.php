<?php

namespace App\Modules\Reports\Tests\Feature;

use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplyChain;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC4b: the purchase price variance report on one hand-computed scenario.
 *
 * PO (Pran): juice 10 × 20.00; soap 10 × 50.00 less 10 % → ordered net 20.0000 / 45.0000.
 *   GRN-A 10 Nov: juice 4 at 21.00 (+5.00 %, over the 2 % tolerance, approved) → extra 4.00;
 *                 soap 5 at 50.00 less 10 % (no variance: not listed).
 *   GRN-B 12 Nov: juice 3 at 20.20 (+1.00 %) → extra 0.60; soap 5 at 48.00 less 10 % = 43.20
 *                 (−4.00 %) → extra −9.00.
 *   A direct receipt (no order) is never listed.
 *   → 3 rows, quantity 12, extra cost −4.40; over tolerance only: GRN-A juice, 4.00.
 */
class PurchasePriceVarianceReportTest extends TestCase
{
    use BuildsSupplyChain, InteractsWithStock, InteractsWithTenancy, ReadsExports, RefreshDatabase;

    private const NOV = ['date_from' => '2026-11-01', 'date_to' => '2026-11-30'];

    /**
     * @param  array<string, mixed>  $params
     */
    private function report(array $params = []): TestResponse
    {
        return $this->getJson('/api/v1/reports/purchase_price_variance?'.http_build_query($params + self::NOV));
    }

    /**
     * @param  array<string, array{0: string, 1: string, 2?: string}>  $lines  order line id => [quantity, unit cost, discount %]
     * @return array<string, mixed>
     */
    private function receive(array $order, string $invoiceDate, string $invoice, array $lines): array
    {
        $variants = collect($order['lines'])->pluck('variant.id', 'id');

        return $this->postJson('/api/v1/purchasing/receipts', [
            'purchase_order_id' => $order['id'], 'supplier_id' => $order['supplier']['id'], 'store_id' => $order['store']['id'],
            'invoice_date' => $invoiceDate, 'supplier_invoice_number' => $invoice, 'approve_variance' => true,
            'lines' => collect($lines)->map(fn (array $l, string $lineId) => [
                'purchase_order_line_id' => $lineId, 'variant_id' => $variants[$lineId], 'quantity' => $l[0], 'unit_cost' => $l[1],
                'discount_percent' => $l[2] ?? '0', 'tax_rate' => '0',
            ])->values()->all(),
        ])->assertCreated()->json('data');
    }

    /**
     * @return array{admin: User, org: mixed, branch: mixed, a: array<string, mixed>, b: array<string, mixed>}
     */
    private function scenario(): array
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-20 06:00:00', 'UTC'));
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $pran = $this->supplier($org, 'Pran');
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $soap = $this->stockedVariant($org, 'Soap');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $order = $this->postJson('/api/v1/purchasing/orders', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'order_date' => '2026-11-05',
            'lines' => [
                ['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '20', 'tax_rate' => '0'],
                ['variant_id' => $soap->id, 'quantity' => '10', 'unit_cost' => '50', 'tax_rate' => '0', 'discount_percent' => '10'],
            ],
        ])->assertCreated()->json('data');
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/place")->assertOk();
        [$juiceLine, $soapLine] = [$order['lines'][0]['id'], $order['lines'][1]['id']];

        $a = $this->receive($order, '2026-11-10', 'PR-1', [$juiceLine => ['4', '21'], $soapLine => ['5', '50', '10']]);
        $b = $this->receive($order, '2026-11-12', 'PR-2', [$juiceLine => ['3', '20.20'], $soapLine => ['5', '48', '10']]);
        $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'invoice_date' => '2026-11-12',
            'lines' => [['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '30']],
        ])->assertCreated();

        return ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'a' => $a, 'b' => $b];
    }

    public function test_rows_totals_and_the_over_tolerance_filter(): void
    {
        ['admin' => $admin, 'a' => $a, 'b' => $b] = $this->scenario();

        $response = $this->report(['sort' => 'date'])->assertOk()
            ->assertJsonPath('meta.pagination.total', 3)
            ->assertJsonPath('meta.totals', ['quantity' => '12.000', 'extra_cost' => '-4.40']);
        $pick = fn (array $row) => array_intersect_key($row, array_flip(['date', 'receipt_number', 'supplier_name', 'product', 'ordered', 'received', 'variance_percent', 'quantity', 'extra_cost', 'approved_by']));
        $rows = collect($response->json('data'))->map($pick)->sortBy(fn (array $r) => $r['date'].$r['product'])->values()->all();
        $this->assertSame([
            ['date' => '2026-11-10', 'receipt_number' => $a['number'], 'supplier_name' => 'Pran', 'product' => 'Mango Juice', 'ordered' => '20.0000', 'received' => '21.0000',
                'variance_percent' => '5.00', 'quantity' => '4.000', 'extra_cost' => '4.00', 'approved_by' => $admin->name],
            ['date' => '2026-11-12', 'receipt_number' => $b['number'], 'supplier_name' => 'Pran', 'product' => 'Mango Juice', 'ordered' => '20.0000', 'received' => '20.2000',
                'variance_percent' => '1.00', 'quantity' => '3.000', 'extra_cost' => '0.60', 'approved_by' => null],
            ['date' => '2026-11-12', 'receipt_number' => $b['number'], 'supplier_name' => 'Pran', 'product' => 'Soap', 'ordered' => '45.0000', 'received' => '43.2000',
                'variance_percent' => '-4.00', 'quantity' => '5.000', 'extra_cost' => '-9.00', 'approved_by' => null],
        ], $rows);

        // Sorting by the extra cost (SQL-paged).
        $this->assertSame(['-9.00', '0.60', '4.00'], array_column($this->report(['sort' => 'extra_cost'])->json('data'), 'extra_cost'));

        // Only over tolerance: the organization's tolerance (2 % default, then 0.5 %).
        $this->report(['only_over_tolerance' => '1'])->assertJsonPath('meta.pagination.total', 1)
            ->assertJsonPath('data.0.product', 'Mango Juice')->assertJsonPath('data.0.variance_percent', '5.00')
            ->assertJsonPath('meta.totals', ['quantity' => '4.000', 'extra_cost' => '4.00']);
        $this->patchJson('/api/v1/purchasing/approval-settings', ['price_tolerance_percent' => '0.50'])->assertOk();
        $this->report(['only_over_tolerance' => 'true'])->assertJsonPath('meta.pagination.total', 2)->assertJsonPath('meta.totals.extra_cost', '4.60');

        // The period is by invoice date.
        $this->report(['date_to' => '2026-11-11'])->assertJsonPath('meta.pagination.total', 1)->assertJsonPath('meta.totals.extra_cost', '4.00');

        // Export like the other reports.
        $csv = $this->csvRows($this->get('/api/v1/reports/purchase_price_variance?date_from=2026-11-01&date_to=2026-11-30&sort=date&export=csv')->assertOk());
        $this->assertSame(['Date', 'Receipt', 'Supplier', 'Product', 'Ordered unit cost', 'Received unit cost', 'Variance %', 'Quantity', 'Extra cost', 'Approved by'], $csv[0]);
        $this->assertCount(1 + 3, $csv);
    }

    public function test_branch_and_tenant_scoping(): void
    {
        ['org' => $org, 'branch' => $branch] = $this->scenario();
        $north = $this->createBranch($org, 'NORTH');

        $this->report(['branch_id' => $branch->id])->assertJsonPath('meta.pagination.total', 3);
        $this->report(['branch_id' => $north->id])->assertJsonPath('meta.pagination.total', 0)->assertJsonPath('meta.totals.extra_cost', '0.00');

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$north->id]));
        $this->report()->assertOk()->assertJsonPath('meta.pagination.total', 0);
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]));
        $this->report()->assertOk()->assertJsonPath('meta.pagination.total', 3);
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]));
        $this->report()->assertForbidden();

        ['admin' => $rival] = $this->provisionTenant('Rival');
        $this->actingAsUser($rival);
        $this->report()->assertOk()->assertJsonPath('meta.pagination.total', 0);
    }
}
