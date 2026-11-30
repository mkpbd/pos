<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Products\Infrastructure\Models\ProductBarcode;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC8 §4: ordering in cartons — purchase order and receipt lines entered in a variant's pack
 * keep the pack (count, units snapshot, name, price per pack) while quantity and unit cost stay
 * in stock units; receipts default to the order line's pack; reorder orders in the catalog's
 * pack; the PO and GRN documents show cartons.
 */
class PurchasePacksTest extends TestCase
{
    use BuildsProcurement, ReadsExports, RefreshDatabase;

    private function pack(Organization $org, string $variantId, string $units = '24', ?string $name = 'Carton', ?string $barcode = null): string
    {
        return $this->inTenant($org, fn () => ProductBarcode::query()->create([
            'organization_id' => $org->id, 'variant_id' => $variantId, 'barcode' => $barcode ?? 'PK-'.Str::random(8), 'units' => $units, 'pack_name' => $name,
        ])->id);
    }

    /**
     * @param  list<array<string, mixed>>  $lines
     */
    private function postOrder(string $supplierId, string $store, array $lines): TestResponse
    {
        return $this->postJson('/api/v1/purchasing/orders', [
            'supplier_id' => $supplierId, 'store_id' => $store, 'order_date' => now()->toDateString(), 'lines' => $lines,
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $lines
     * @param  array<string, mixed>  $extra
     */
    private function receive(string $supplierId, string $store, array $lines, array $extra = []): TestResponse
    {
        return $this->postJson('/api/v1/purchasing/receipts', $extra + [
            'supplier_id' => $supplierId, 'store_id' => $store, 'invoice_date' => now()->toDateString(), 'lines' => $lines,
        ]);
    }

    private function averageCost(Organization $org, string $store, string $variantId): string
    {
        return $this->inTenant($org, fn () => StockLevel::query()->where('store_id', $store)->where('variant_id', $variantId)->firstOrFail()->average_cost);
    }

    public function test_order_in_cartons_derives_quantity_and_unit_cost(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $carton = $this->pack($org, $juice->id);
        $this->actingAsUser($admin);

        $order = $this->postOrder($pran->id, $store, [['variant_id' => $juice->id, 'pack_barcode_id' => $carton, 'pack_quantity' => '10', 'pack_unit_cost' => '430']])
            ->assertCreated()->json('data');

        $line = $order['lines'][0];
        // 430 ÷ 24 = 17.91666… → 17.9167 per piece; 240 × 17.9167 = 4300.008 → 4300.01.
        $this->assertSame(['240.000', '17.9167', '4300.01'], [$line['quantity'], $line['unit_cost'], $line['line_subtotal']]);
        $this->assertSame([$carton, '10.000', '24.000', 'Carton', '430.0000'], [$line['pack_barcode_id'], $line['pack_quantity'], $line['units_per_pack'], $line['pack_name'], $line['pack_unit_cost']]);
        $this->assertSame('4300.01', $order['total']);

        // Quantity and unit cost may be sent too when they agree; a line in pieces has no pack.
        $agreeing = $this->postOrder($pran->id, $store, [['variant_id' => $juice->id, 'pack_barcode_id' => $carton, 'pack_quantity' => '2', 'quantity' => '48', 'unit_cost' => '18']])
            ->assertCreated()->json('data.lines.0');
        $this->assertSame(['48.000', '18.0000', '2.000', null], [$agreeing['quantity'], $agreeing['unit_cost'], $agreeing['pack_quantity'], $agreeing['pack_unit_cost']]);
        $pieces = $this->postOrder($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '7', 'unit_cost' => '18']])->assertCreated()->json('data.lines.0');
        $this->assertSame([null, null, null, null], [$pieces['pack_barcode_id'], $pieces['pack_quantity'], $pieces['units_per_pack'], $pieces['pack_name']]);

        // A pack count given with only the quantity is derived from it (exact), editing keeps the pack.
        $this->putJson("/api/v1/purchasing/orders/{$order['id']}", [
            'supplier_id' => $pran->id, 'store_id' => $store, 'order_date' => now()->toDateString(),
            'lines' => [['variant_id' => $juice->id, 'pack_barcode_id' => $carton, 'quantity' => '120', 'unit_cost' => '18']],
        ])->assertOk()->assertJsonPath('data.lines.0.pack_quantity', '5.000')->assertJsonPath('data.lines.0.quantity', '120.000');
    }

    public function test_disagreements_foreign_packs_and_other_tenants_packs_are_refused(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $water = $this->stockedVariant($org, 'Water');
        $pran = $this->supplier($org, 'Pran');
        $carton = $this->pack($org, $juice->id);
        $waterCarton = $this->pack($org, $water->id, '12');
        $unitBarcode = $this->pack($org, $juice->id, '1', null);
        ['organization' => $other] = $this->provisionTenant('Other Shop');
        $foreign = $this->pack($other, $this->stockedVariant($other, 'Mango Juice')->id);
        $this->actingAsUser($admin);
        $line = fn (array $l) => [['variant_id' => $juice->id, 'unit_cost' => '18'] + $l];

        $this->postOrder($pran->id, $store, $line(['pack_barcode_id' => $carton, 'pack_quantity' => '10', 'quantity' => '200']))->assertStatus(422)
            ->assertJsonPath('error.details', ['lines.0.quantity' => ['The quantity must be 240.000 (10.000 × 24.000), or leave it out.']]);
        $this->postOrder($pran->id, $store, [['variant_id' => $juice->id, 'pack_barcode_id' => $carton, 'pack_quantity' => '10', 'pack_unit_cost' => '432', 'unit_cost' => '17']])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['lines.0.unit_cost']]]);
        foreach ([$waterCarton, $unitBarcode, $foreign, (string) Str::uuid()] as $pack) {
            $this->postOrder($pran->id, $store, $line(['pack_barcode_id' => $pack, 'pack_quantity' => '1']))->assertStatus(422)
                ->assertJsonPath('error.details', ['lines.0.pack_barcode_id' => ['This pack does not belong to the product.']]);
        }
        $this->postOrder($pran->id, $store, $line(['pack_quantity' => '1']))->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['lines.0.pack_barcode_id']]]);
        $this->postOrder($pran->id, $store, $line(['pack_barcode_id' => $carton, 'quantity' => '25']))->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['lines.0.pack_quantity']]]);
        $this->postOrder($pran->id, $store, $line(['pack_barcode_id' => $carton, 'pack_quantity' => '0.1']))->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['lines.0.quantity']]]); // 2.4 pcs
        $this->postOrder($pran->id, $store, [['variant_id' => $juice->id, 'pack_barcode_id' => $carton]])->assertStatus(422)
            ->assertJsonStructure(['error' => ['details' => ['lines.0.quantity', 'lines.0.unit_cost']]]);
        $this->receive($pran->id, $store, $line(['pack_barcode_id' => $waterCarton, 'pack_quantity' => '1']))->assertStatus(422)
            ->assertJsonStructure(['error' => ['details' => ['lines.0.pack_barcode_id']]]);
    }

    public function test_receipt_defaults_to_the_order_pack_and_stock_stays_in_pieces(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $carton = $this->pack($org, $juice->id);
        $this->actingAsUser($admin);
        $order = $this->postOrder($pran->id, $store, [['variant_id' => $juice->id, 'pack_barcode_id' => $carton, 'pack_quantity' => '10', 'pack_unit_cost' => '432']])
            ->assertCreated()->json('data');
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/place")->assertOk();
        $orderLine = $order['lines'][0]['id'];
        $against = fn () => ['purchase_order_id' => $order['id'], 'supplier_invoice_number' => 'INV-'.Str::random(6)];
        $line = fn (array $l) => [['variant_id' => $juice->id, 'purchase_order_line_id' => $orderLine] + $l];

        // Packs counted, the ordered price: the order's carton and its price per carton apply.
        $first = $this->receive($pran->id, $store, $line(['pack_quantity' => '4', 'unit_cost' => '18']), $against())->assertCreated()->json('data.lines.0');
        $this->assertSame(['96.000', '18.0000', $carton, '4.000', '24.000', 'Carton', '432.0000'], [
            $first['quantity'], $first['unit_cost'], $first['pack_barcode_id'], $first['pack_quantity'], $first['units_per_pack'], $first['pack_name'], $first['pack_unit_cost'],
        ]);
        // A quantity that is a whole number of cartons is in cartons; one that is not stays in pieces;
        // an explicit null pack is pieces.
        $this->assertSame('2.000', $this->receive($pran->id, $store, $line(['quantity' => '48', 'unit_cost' => '18']), $against())->assertCreated()->json('data.lines.0.pack_quantity'));
        $loose = $this->receive($pran->id, $store, $line(['quantity' => '25', 'unit_cost' => '18']), $against())->assertCreated()->json('data.lines.0');
        $this->assertSame([null, null], [$loose['pack_barcode_id'], $loose['pack_quantity']]);
        $this->assertNull($this->receive($pran->id, $store, $line(['quantity' => '24', 'unit_cost' => '18', 'pack_barcode_id' => null]), $against())->assertCreated()->json('data.lines.0.pack_quantity'));
        // A different price per carton: the unit cost follows it.
        $dearer = $this->receive($pran->id, $store, $line(['pack_quantity' => '1', 'pack_unit_cost' => '456']), $against() + ['approve_variance' => true])->assertCreated()->json('data.lines.0');
        $this->assertSame(['24.000', '19.0000', '456.0000'], [$dearer['quantity'], $dearer['unit_cost'], $dearer['pack_unit_cost']]);

        // Counted against the order and stocked in pieces, at the weighted average per piece.
        $this->assertSame('217.000', $this->getJson("/api/v1/purchasing/orders/{$order['id']}")->assertOk()->json('data.lines.0.received_quantity'));
        $this->assertSame('217.000', $this->stockRow($juice->id, $store)['quantity']);
        // (193 × 18 + 24 × 19) ÷ 217 = 18.1106
        $this->assertSame('18.1106', $this->averageCost($org, $store, $juice->id));
        // Over the open quantity (23 left) in cartons is refused like in pieces.
        $this->receive($pran->id, $store, $line(['pack_quantity' => '1', 'unit_cost' => '18']), $against())->assertStatus(422)
            ->assertJsonStructure(['error' => ['details' => ['lines.0.quantity']]]);
    }

    public function test_a_receipt_awaiting_inspection_keeps_its_packs(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $carton = $this->pack($org, $juice->id);
        $this->actingAsUser($admin);
        $this->patchJson('/api/v1/purchasing/approval-settings', ['inspection_required' => true])->assertOk();

        $receipt = $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'pack_barcode_id' => $carton, 'pack_quantity' => '2', 'pack_unit_cost' => '480']])
            ->assertCreated()->json('data');
        $this->assertSame(['awaiting_inspection', '48.000', '2.000', '480.0000'], [$receipt['status'], $receipt['lines'][0]['quantity'], $receipt['lines'][0]['pack_quantity'], $receipt['lines'][0]['pack_unit_cost']]);

        $posted = $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", ['lines' => [['line_id' => $receipt['lines'][0]['id'], 'rejected_quantity' => '3', 'rejection_reason' => 'damaged']]])
            ->assertOk()->json('data.lines.0');
        // Rejections stay in pieces; the delivered cartons are kept.
        $this->assertSame(['48.000', '3.000', '45.000', $carton, '2.000', '480.0000', '20.0000'], [
            $posted['quantity'], $posted['rejected_quantity'], $posted['accepted_quantity'], $posted['pack_barcode_id'], $posted['pack_quantity'], $posted['pack_unit_cost'], $posted['unit_cost'],
        ]);
        $this->assertSame('45.000', $this->stockRow($juice->id, $store)['quantity']);

        // A return against it is in pieces: its lines carry no pack keys at all (not false, not null).
        $return = $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/returns", [
            'reason' => 'Damaged', 'lines' => [['goods_receipt_line_id' => $receipt['lines'][0]['id'], 'quantity' => '5']],
        ])->assertCreated()->json('data');
        $this->assertSame('5.000', $return['lines'][0]['quantity']);
        foreach (['pack_barcode_id', 'pack_quantity', 'units_per_pack', 'pack_name', 'pack_unit_cost'] as $key) {
            $this->assertArrayNotHasKey($key, $return['lines'][0]);
            $this->assertArrayNotHasKey($key, $this->getJson("/api/v1/purchasing/returns/{$return['id']}")->assertOk()->json('data.lines.0'));
        }
    }

    public function test_reorder_orders_in_the_catalog_pack(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $water = $this->stockedVariant($org, 'Water');
        $pran = $this->supplier($org, 'Pran');
        $carton = $this->pack($org, $juice->id);
        $this->pack($org, $water->id, '12');
        $this->actingAsUser($admin);
        $this->catalogRow($pran->id, $juice->id, ['pack_size' => '24']);
        $this->catalogRow($pran->id, $water->id, ['pack_size' => '6']); // no pack of 6 units: pieces

        $created = $this->postJson('/api/v1/purchasing/reorder-suggestions/purchase-orders', ['store_id' => $store, 'lines' => [
            ['variant_id' => $juice->id, 'supplier_id' => $pran->id, 'quantity' => '48', 'unit_cost' => '18'],
            ['variant_id' => $water->id, 'supplier_id' => $pran->id, 'quantity' => '12', 'unit_cost' => '10'],
        ]], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated()->json('data.purchase_orders.0');

        $lines = collect($this->getJson("/api/v1/purchasing/orders/{$created['id']}")->assertOk()->json('data.lines'))->keyBy('variant.id');
        $this->assertSame([$carton, '2.000', '48.000', '18.0000'], [$lines[$juice->id]['pack_barcode_id'], $lines[$juice->id]['pack_quantity'], $lines[$juice->id]['quantity'], $lines[$juice->id]['unit_cost']]);
        $this->assertNull($lines[$water->id]['pack_barcode_id']);
        $this->assertSame('984.00', $created['total']); // 48 × 18 + 12 × 10
    }

    public function test_documents_show_cartons(): void
    {
        $pdf = $this->fakePdfRenderer();
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $water = $this->stockedVariant($org, 'Water');
        $pran = $this->supplier($org, 'Pran');
        $carton = $this->pack($org, $juice->id);
        $this->actingAsUser($admin);
        $order = $this->postOrder($pran->id, $store, [
            ['variant_id' => $juice->id, 'pack_barcode_id' => $carton, 'pack_quantity' => '10', 'pack_unit_cost' => '432'],
            ['variant_id' => $water->id, 'quantity' => '7', 'unit_cost' => '10'],
        ])->assertCreated()->json('data');

        $this->get("/api/v1/purchasing/orders/{$order['id']}/pdf")->assertOk();
        $html = $pdf->lastHtml();
        foreach (['10 Carton × 24 = 240 pcs', '432.00 / Carton', '18.00 / pcs', '7 pcs'] as $text) {
            $this->assertStringContainsString($text, $html);
        }

        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/place")->assertOk();
        $receipt = $this->receive($pran->id, $store, [
            ['variant_id' => $juice->id, 'purchase_order_line_id' => $order['lines'][0]['id'], 'pack_quantity' => '3', 'unit_cost' => '18'],
        ], ['purchase_order_id' => $order['id']])->assertCreated()->json('data');
        $this->get("/api/v1/purchasing/receipts/{$receipt['id']}/pdf")->assertOk();
        $html = $pdf->lastHtml();
        foreach (['3 Carton × 24 = 72 pcs', '432.00 / Carton'] as $text) {
            $this->assertStringContainsString($text, $html);
        }
    }
}
