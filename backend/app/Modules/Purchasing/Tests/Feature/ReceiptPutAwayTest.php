<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * SC7: the put-away list of a goods receipt — accepted + bonus quantities in the receiving
 * store's location order, unassigned last; JSON and PDF.
 */
class ReceiptPutAwayTest extends TestCase
{
    use BuildsProcurement, ReadsExports, RefreshDatabase;

    public function test_put_away_lists_lines_in_location_order_with_unassigned_last(): void
    {
        $pdf = $this->fakePdfRenderer();
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pills = $this->stockedVariant($org, 'Paracetamol', ['track_batches' => true]);
        $tea = $this->stockedVariant($org, 'Green Tea');
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $back = $this->postJson("/api/v1/inventory/stores/{$store}/locations", ['code' => 'B-04'])->assertCreated()->json('data');
        $front = $this->postJson("/api/v1/inventory/stores/{$store}/locations", ['code' => 'A-01', 'sort_order' => 1])->assertCreated()->json('data');
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $back['id']], ['location_id' => $front['id']]]])->assertOk();
        $this->putJson("/api/v1/inventory/variants/{$pills->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $front['id']]]])->assertOk();

        $receipt = $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'invoice_date' => '2026-11-20', 'supplier_invoice_number' => 'INV-77',
            'lines' => [
                ['variant_id' => $tea->id, 'quantity' => '6', 'unit_cost' => '5'],
                ['variant_id' => $juice->id, 'quantity' => '10', 'bonus_quantity' => '2', 'unit_cost' => '18'],
                ['variant_id' => $pills->id, 'quantity' => '4', 'unit_cost' => '3', 'batch_number' => 'PX-1', 'expires_on' => '2027-05-31'],
            ],
        ])->assertCreated()->json('data');

        $data = $this->getJson("/api/v1/purchasing/receipts/{$receipt['id']}/put-away")->assertOk()->json('data');
        $this->assertSame($receipt['number'], $data['receipt']['number']);
        $this->assertSame(['Paracetamol', 'Mango Juice', 'Green Tea'], array_column(array_column($data['lines'], 'variant'), 'product_name'));
        $this->assertSame(['A-01', 'B-04', null], array_map(fn ($l) => $l['location']['code'] ?? null, $data['lines']));
        $this->assertSame(['4.000', '12.000', '6.000'], array_column($data['lines'], 'quantity'), 'accepted + bonus');
        $this->assertSame(['A-01'], $data['lines'][1]['overflow']);
        $this->assertSame('PX-1', $data['lines'][0]['batch']['batch_number']);

        $this->get("/api/v1/purchasing/receipts/{$receipt['id']}/put-away?format=pdf")->assertOk()
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertHeader('Content-Disposition', 'inline; filename="'.$receipt['number'].'-put-away.pdf"');
        $html = $pdf->lastHtml();
        foreach (['Put-away list', $receipt['number'], 'Pran', 'INV-77', 'Main Store', 'A-01', 'B-04', 'No location', 'PX-1', '31 May 2027', 'Green Tea'] as $text) {
            $this->assertStringContainsString($text, $html);
        }
        $this->assertLessThan(strpos($html, 'No location'), strpos($html, 'Mango Juice'), 'unassigned last');
        $this->assertStringNotContainsString('18.00', $html, 'no prices');
    }

    public function test_put_away_permissions_and_isolation(): void
    {
        $this->fakePdfRenderer();
        ['admin' => $admin, 'org' => $org, 'branch' => $main, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $receipt = $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'invoice_date' => now()->toDateString(),
            'lines' => [['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '10']],
        ])->assertCreated()->json('data');
        $north = $this->createBranch($org, 'NORTH');
        $northManager = $this->createUserWithRole($org, SystemRole::BranchManager, [$north->id]);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$main->id]);
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant, [$main->id]);
        ['admin' => $foreign] = $this->provisionTenant('Other Co');

        $this->actingAsUser($accountant)->getJson("/api/v1/purchasing/receipts/{$receipt['id']}/put-away")->assertOk()->assertJsonPath('data.lines.0.location', null);
        $this->actingAsUser($cashier)->getJson("/api/v1/purchasing/receipts/{$receipt['id']}/put-away")->assertForbidden();
        $this->actingAsUser($northManager)->getJson("/api/v1/purchasing/receipts/{$receipt['id']}/put-away")->assertNotFound();
        $this->actingAsUser($foreign)->getJson("/api/v1/purchasing/receipts/{$receipt['id']}/put-away")->assertNotFound();
    }
}
