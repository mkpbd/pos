<?php

namespace App\Modules\Inventory\Tests\Feature;

use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * SC7: the pick list of a stock transfer — the source store's locations, batches, quantities.
 */
class TransferPickListTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, ReadsExports, RefreshDatabase;

    private function location(Organization $org, string $storeId, string $code, int $sortOrder): string
    {
        $id = (string) Str::uuid();
        DB::table('storage_locations')->insert([
            'id' => $id, 'organization_id' => $org->id, 'store_id' => $storeId, 'code' => $code,
            'sort_order' => $sortOrder, 'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function home(Organization $org, string $storeId, string $variantId, string $locationId, bool $primary = true): void
    {
        DB::table('variant_locations')->insert([
            'id' => (string) Str::uuid(), 'organization_id' => $org->id, 'store_id' => $storeId, 'variant_id' => $variantId,
            'location_id' => $locationId, 'is_primary' => $primary, 'sort' => 0, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    public function test_lines_follow_the_source_store_locations_with_batches_and_a_pdf(): void
    {
        $pdf = $this->fakePdfRenderer();
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $north = $this->createBranch($org, 'NORTH');
        $from = $this->mainStoreId($org);
        $to = $north->stores()->firstOrFail()->id;
        $pills = $this->stockedVariant($org, 'Paracetamol', ['track_batches' => true]);
        $soap = $this->stockedVariant($org, 'Soap');
        $brush = $this->stockedVariant($org, 'Brush');
        $this->actingAsUser($admin);
        foreach ([[$pills, 'B-LATE', '2027-12-31'], [$pills, 'B-EARLY', '2027-03-31']] as [$variant, $batch, $expires]) {
            $this->adjust($from, 'opening', ['variant_id' => $variant->id, 'quantity' => '10', 'unit_cost' => '6.75', 'batch_number' => $batch, 'expires_on' => $expires]);
        }
        $this->adjust($from, 'opening', ['variant_id' => $soap->id, 'quantity' => '10', 'unit_cost' => '2']);
        $this->adjust($from, 'opening', ['variant_id' => $brush->id, 'quantity' => '10', 'unit_cost' => '3']);
        $front = $this->location($org, $from, 'A-01', 10);
        $back = $this->location($org, $from, 'D-04', 40);
        $this->home($org, $from, $soap->id, $back);
        $this->home($org, $from, $pills->id, $front);
        $this->home($org, $from, $pills->id, $back, primary: false);
        // A home in the destination store does not count for picking.
        $this->home($org, $to, $brush->id, $this->location($org, $to, 'AA-00', 0));

        $batch = fn (string $number) => DB::table('batches')->where('batch_number', $number)->value('id');
        $transfer = $this->postJson('/api/v1/inventory/transfers', [
            'from_store_id' => $from, 'to_store_id' => $to, 'note' => 'Pick the front shelf first',
            'lines' => [['variant_id' => $brush->id, 'quantity' => '1'], ['variant_id' => $soap->id, 'quantity' => '3'], ['variant_id' => $pills->id, 'quantity' => '2', 'batch_id' => $batch('B-LATE')], ['variant_id' => $pills->id, 'quantity' => '10', 'batch_id' => $batch('B-EARLY')]],
        ])->assertCreated()->json('data');

        $data = $this->getJson("/api/v1/inventory/transfers/{$transfer['id']}/pick-list")->assertOk()->json('data');
        $this->assertSame([
            ['A-01', 'Paracetamol', 'B-EARLY', '10.000', ['D-04']],
            ['A-01', 'Paracetamol', 'B-LATE', '2.000', ['D-04']],
            ['D-04', 'Soap', null, '3.000', []],
            ['No location', 'Brush', null, '1.000', []],
        ], array_map(fn (array $l) => [$l['location_label'], $l['product_name'], $l['batch']['batch_number'] ?? null, $l['quantity'], $l['overflow_locations']], $data['lines']));
        $this->assertSame([$transfer['number'], $from, $to], [$data['transfer']['number'], $data['from_store']['id'], $data['to_store']['id']]);

        $this->get("/api/v1/inventory/transfers/{$transfer['id']}/pick-list?format=pdf")->assertOk()
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertHeader('Content-Disposition', 'inline; filename="'.$transfer['number'].'-pick-list.pdf"');
        $html = $pdf->lastHtml();
        foreach (['Transfer pick list', $transfer['number'], 'A-01', 'Also: D-04', 'B-EARLY', '31 Mar 2027', 'No location', 'Brush', 'Pick the front shelf first', 'Picked by'] as $text) {
            $this->assertStringContainsString($text, $html);
        }
        $this->assertLessThan(strpos($html, 'No location'), strpos($html, 'Soap'));
        $this->assertStringNotContainsString('6.75', $html, 'no prices on a pick list');
    }

    public function test_source_branch_only_permissions_and_tenant_isolation(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $north = $this->createBranch($org, 'NORTH');
        $variant = $this->stockedVariant($org);
        $from = $this->mainStoreId($org);
        $this->actingAsUser($admin)->adjust($from, 'opening', ['variant_id' => $variant->id, 'quantity' => '5', 'unit_cost' => '2']);
        $id = $this->postJson('/api/v1/inventory/transfers', [
            'from_store_id' => $from, 'to_store_id' => $north->stores()->firstOrFail()->id,
            'lines' => [['variant_id' => $variant->id, 'quantity' => '2']],
        ])->assertCreated()->json('data.id');
        $mainBranch = DB::table('stores')->where('id', $from)->value('branch_id');
        $sourceStaff = $this->createUserWithRole($org, SystemRole::InventoryManager, [$mainBranch]);
        $destinationManager = $this->createUserWithRole($org, SystemRole::BranchManager, [$north->id]);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$mainBranch]);
        ['admin' => $foreign] = $this->provisionTenant('Other Co');

        $this->actingAsUser($sourceStaff)->getJson("/api/v1/inventory/transfers/{$id}/pick-list")->assertOk()->assertJsonPath('data.lines.0.location_label', 'No location');
        $this->actingAsUser($destinationManager)->getJson("/api/v1/inventory/transfers/{$id}/pick-list")->assertNotFound();
        $this->actingAsUser($cashier)->getJson("/api/v1/inventory/transfers/{$id}/pick-list")->assertForbidden();
        $this->actingAsUser($foreign)->getJson("/api/v1/inventory/transfers/{$id}/pick-list")->assertNotFound();
    }
}
