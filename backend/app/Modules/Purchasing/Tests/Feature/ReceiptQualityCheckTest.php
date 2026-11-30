<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC5 §1: the quality check at receiving — rejected quantities (one step), the inspection of
 * receipts awaiting it (two steps), the rejection note and the supplier quality rate.
 */
class ReceiptQualityCheckTest extends TestCase
{
    use BuildsProcurement, ReadsExports, ReadsJournals, RefreshDatabase;

    /**
     * @param  list<array<string, mixed>>  $lines
     * @param  array<string, mixed>  $extra
     */
    private function receive(string $supplierId, string $store, array $lines, array $extra = []): TestResponse
    {
        return $this->postJson('/api/v1/purchasing/receipts', $extra + [
            'supplier_id' => $supplierId, 'store_id' => $store, 'invoice_date' => $this->today(), 'lines' => $lines,
        ]);
    }

    /**
     * An order for 10 × 20 (15 % VAT), placed.
     *
     * @return array<string, mixed>
     */
    private function placedOrder(string $supplierId, string $store, string $variantId): array
    {
        $order = $this->draftOrder($supplierId, $store, [['variant_id' => $variantId, 'quantity' => '10', 'unit_cost' => '20', 'tax_rate' => '15']]);
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/place")->assertOk();

        return $order;
    }

    private function averageCost(Organization $org, string $store, string $variantId): ?string
    {
        return $this->inTenant($org, fn () => StockLevel::query()->where('store_id', $store)->where('variant_id', $variantId)->first()?->average_cost);
    }

    private function onHand(string $variantId, string $store): string
    {
        return $this->stockRow($variantId, $store)['quantity'] ?? '0.000';
    }

    private function balance(string $supplierId): string
    {
        return $this->getJson("/api/v1/purchasing/supplier-balances?supplier_ids[]={$supplierId}")->assertOk()->json("data.{$supplierId}");
    }

    private function requireInspection(bool $on = true): void
    {
        $this->patchJson('/api/v1/purchasing/approval-settings', ['inspection_required' => $on])->assertOk();
    }

    public function test_one_step_rejection_posts_only_the_accepted_quantity(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $this->postFrom($org);
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $order = $this->placedOrder($pran->id, $store, $juice->id);
        $line = fn (string $qty, array $extra = []) => $extra + ['variant_id' => $juice->id, 'purchase_order_line_id' => $order['lines'][0]['id'], 'quantity' => $qty, 'unit_cost' => '20', 'tax_rate' => '15'];
        $receiveAgainst = fn (array $l, array $extra = []) => $this->receive($pran->id, $store, [$l], $extra + ['purchase_order_id' => $order['id']]);

        // Validation: at most the delivered quantity, a reason, whole units, a known reason.
        $receiveAgainst($line('10', ['rejected_quantity' => '11', 'rejection_reason' => 'damaged']))->assertStatus(422)
            ->assertJsonPath('error.details', ['lines.0.rejected_quantity' => ['At most the delivered quantity (10.000) can be rejected.']]);
        $receiveAgainst($line('10', ['rejected_quantity' => '3']))->assertStatus(422)
            ->assertJsonPath('error.details', ['lines.0.rejection_reason' => ['Choose why the goods were rejected.']]);
        $receiveAgainst($line('10', ['rejected_quantity' => '1.5', 'rejection_reason' => 'damaged']))->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['lines.0.rejected_quantity']]]);
        $receiveAgainst($line('10', ['rejected_quantity' => '1', 'rejection_reason' => 'broken']))->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['lines.0.rejection_reason']]]);
        // The accepted quantity counts against the order: 12 delivered, 2 rejected = the 10 ordered.
        $receiveAgainst($line('12', ['rejected_quantity' => '1', 'rejection_reason' => 'damaged']))->assertStatus(422)
            ->assertJsonPath('error.details', ['lines.0.quantity' => ['Only 10.000 still open on the order.']]);

        $receipt = $receiveAgainst($line('10', ['rejected_quantity' => '3', 'rejection_reason' => 'damaged', 'rejection_note' => ' Crushed cartons ']), ['supplier_invoice_number' => 'INV-77'])
            ->assertCreated()->json('data');
        $l = $receipt['lines'][0];
        $this->assertSame('posted', $receipt['status']);
        $this->assertSame(['10.000', '3.000', '7.000', 'damaged', 'Damaged', 'Crushed cartons'], [$l['quantity'], $l['rejected_quantity'], $l['accepted_quantity'], $l['rejection_reason'], $l['rejection_reason_label'], $l['rejection_note']]);
        $this->assertSame(['140.00', '21.00', '161.00', '20.0000'], [$l['line_subtotal'], $l['line_tax'], $l['line_total'], $l['landed_unit_cost']]);
        $this->assertSame(['140.00', '21.00', '161.00', '161.00'], [$receipt['subtotal'], $receipt['tax_total'], $receipt['total'], $receipt['payable_total']]);

        // Stock and cost: the 7 accepted.
        $this->assertSame('7.000', $this->onHand($juice->id, $store));
        $this->assertSame('20.0000', $this->averageCost($org, $store, $juice->id));
        // Payable, journal, Mushak-6.1 and the purchases report: the accepted value.
        $this->assertSame('161.00', $this->balance($pran->id));
        $this->assertSame(['dr inventory 140.00', 'dr vat_input 21.00', "cr payables 161.00 supplier:{$pran->id}"], $this->journalLines('goods_receipt', $receipt['id'], branchId: $branch->id));
        $day = ['date_from' => $this->today(), 'date_to' => $this->today()];
        $register = $this->getJson('/api/v1/reports/mushak_6_1?'.http_build_query($day))->assertOk()
            ->assertJsonPath('meta.totals', ['value' => '140.00', 'sd' => '0.00', 'vat' => '21.00', 'total' => '161.00']);
        $this->assertEquals(7, (float) $register->json('data.0.quantity'));
        $this->assertEquals(7, (float) $this->getJson('/api/v1/reports/purchases?'.http_build_query($day))->assertOk()->json('data.0.quantity'));

        // The order received the 7 accepted; the 3 rejected can be delivered again.
        $po = $this->getJson("/api/v1/purchasing/orders/{$order['id']}")->assertOk()->json('data');
        $this->assertSame(['partially_received', '7.000'], [$po['status'], $po['lines'][0]['received_quantity']]);
        $receiveAgainst($line('4'))->assertStatus(422)->assertJsonPath('error.details', ['lines.0.quantity' => ['Only 3.000 still open on the order.']]);
        $receiveAgainst($line('3'))->assertCreated();
        $po = $this->getJson("/api/v1/purchasing/orders/{$order['id']}")->assertOk()->json('data');
        $this->assertSame(['received', '10.000'], [$po['status'], $po['lines'][0]['received_quantity']]);

        // A return can only send back what was accepted.
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/returns", ['reason' => 'Faulty', 'lines' => [['goods_receipt_line_id' => $l['id'], 'quantity' => '8']]])
            ->assertStatus(422)->assertJsonPath('error.details', ['lines.0.quantity' => ['Only 7.000 can still be returned.']]);

        // The receipt document shows the accepted quantity and the rejected part.
        $pdf = $this->fakePdfRenderer();
        $this->get("/api/v1/purchasing/receipts/{$receipt['id']}/pdf")->assertOk();
        $this->assertStringContainsString('Rejected 3 (Damaged)', $pdf->lastHtml());

        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'goods_receipt.posted')->where('subject_id', $receipt['id'])->firstOrFail();
        $this->assertSame(1, $audit->new_values['rejected_lines']);
    }

    public function test_the_bill_discount_and_charges_are_spread_over_the_accepted_value(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $tea = $this->stockedVariant($org, 'Tea');
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);

        // Accepted nets 50 (5 of 10 × 10) and 50 (5 × 10); 10 % of 100 = 10 → 5 + 5; freight 10 by value → 5 + 5.
        $receipt = $this->receive($pran->id, $store, [
            ['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '10', 'tax_rate' => '0', 'rejected_quantity' => '5', 'rejection_reason' => 'quality'],
            ['variant_id' => $tea->id, 'quantity' => '5', 'unit_cost' => '10', 'tax_rate' => '0'],
        ], [
            'bill_discount' => ['type' => 'percent', 'value' => '10'],
            'charges' => [['type' => 'freight', 'amount' => '10', 'allocation' => 'value']],
        ])->assertCreated()->json('data');

        $this->assertSame(['10.00', '90.00', '100.00'], [$receipt['bill_discount_total'], $receipt['subtotal'], $receipt['payable_total']]);
        $lines = collect($receipt['lines'])->keyBy(fn (array $l) => $l['variant']['product_name']);
        $this->assertSame(['5.00', '45.00', '9.0000', '10.0000'], [$lines['Mango Juice']['bill_discount_amount'], $lines['Mango Juice']['line_subtotal'], $lines['Mango Juice']['effective_unit_cost'], $lines['Mango Juice']['landed_unit_cost']]);
        $this->assertSame('5.000', $this->onHand($juice->id, $store));
        $this->assertSame('10.0000', $this->averageCost($org, $store, $juice->id));

        // A delivery rejected in full: nothing stocked or billed; charges have nothing to go on.
        $this->receive($pran->id, $store, [['variant_id' => $tea->id, 'quantity' => '2', 'unit_cost' => '10', 'rejected_quantity' => '2', 'rejection_reason' => 'wrong_item']],
            ['charges' => [['type' => 'freight', 'amount' => '5', 'allocation' => 'quantity']]])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['charges']]]);
        $refused = $this->receive($pran->id, $store, [['variant_id' => $tea->id, 'quantity' => '2', 'unit_cost' => '10', 'rejected_quantity' => '2', 'rejection_reason' => 'wrong_item']])
            ->assertCreated()->json('data');
        $this->assertSame(['0.00', '0.00', '0.000', '10.0000'], [$refused['subtotal'], $refused['payable_total'], $refused['lines'][0]['accepted_quantity'], $refused['lines'][0]['effective_unit_cost']]);
        $this->assertSame('5.000', $this->onHand($tea->id, $store));
    }

    public function test_free_units_are_accepted_and_carry_the_accepted_cost(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);

        // 10 + 2 free at 12; 4 of the paid units rejected → 6 billed (72.00), 8 stocked at 72 ÷ 8 = 9.0000.
        $receipt = $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '10', 'bonus_quantity' => '2', 'unit_cost' => '12', 'tax_rate' => '0', 'rejected_quantity' => '4', 'rejection_reason' => 'expired']])
            ->assertCreated()->json('data');
        $l = $receipt['lines'][0];
        $this->assertSame(['6.000', '2.000', '72.00', '9.0000'], [$l['accepted_quantity'], $l['bonus_quantity'], $l['line_subtotal'], $l['effective_unit_cost']]);
        $this->assertSame('8.000', $this->onHand($juice->id, $store));
        $this->assertSame('9.0000', $this->averageCost($org, $store, $juice->id));

        // Returnable: accepted + free = 8.
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/returns", ['reason' => 'Faulty', 'lines' => [['goods_receipt_line_id' => $l['id'], 'quantity' => '9']]])
            ->assertStatus(422)->assertJsonPath('error.details', ['lines.0.quantity' => ['Only 8.000 can still be returned.']]);
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/returns", ['reason' => 'Faulty', 'lines' => [['goods_receipt_line_id' => $l['id'], 'quantity' => '8']]])
            ->assertCreated()->assertJsonPath('data.total', '72.00');
    }

    public function test_serial_tracked_lines_name_the_accepted_units(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store] = $this->procurementWorld();
        $phone = $this->stockedVariant($org, 'Phone', ['track_serials' => true]);
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $line = ['variant_id' => $phone->id, 'quantity' => '3', 'unit_cost' => '15000', 'rejected_quantity' => '1', 'rejection_reason' => 'damaged'];

        $this->receive($pran->id, $store, [$line + ['serials' => ['S-1', 'S-2', 'S-3']]])->assertStatus(422)
            ->assertJsonPath('error.details', ['lines.0.serials' => ['Enter one serial number per unit of Phone (2 needed, 3 given).']]);
        $receipt = $this->receive($pran->id, $store, [$line + ['serials' => ['S-1', 'S-2']]])->assertCreated()->json('data');

        $this->assertSame(['S-1', 'S-2'], $receipt['lines'][0]['serials']);
        $this->assertSame(['S-1', 'S-2'], DB::table('serial_numbers')->where('status', 'in_stock')->orderBy('serial')->pluck('serial')->all());
        $this->assertSame('2.000', $this->onHand($phone->id, $store));
    }

    public function test_two_step_inspection_posts_nothing_until_inspected(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $this->postFrom($org);
        $pran = $this->supplier($org, 'Pran');
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]);
        $stockManager = $this->createUserWithRole($org, SystemRole::InventoryManager, [$branch->id]);
        $this->actingAsUser($admin);
        $this->requireInspection();
        $this->getJson('/api/v1/purchasing/approval-settings')->assertOk()->assertJsonPath('data.inspection_required', true);
        $order = $this->placedOrder($pran->id, $store, $juice->id);

        // Stored for inspection as delivered (rejections on the form are not taken yet).
        $receipt = $this->receive($pran->id, $store, [[
            'variant_id' => $juice->id, 'purchase_order_line_id' => $order['lines'][0]['id'], 'quantity' => '10', 'unit_cost' => '20', 'tax_rate' => '15',
            'rejected_quantity' => '9', 'rejection_reason' => 'damaged',
        ]], ['purchase_order_id' => $order['id'], 'supplier_invoice_number' => 'INV-9', 'charges' => [['type' => 'freight', 'amount' => '10', 'allocation' => 'value']]])
            ->assertCreated()->json('data');
        $this->assertSame(['awaiting_inspection', '200.00', '0.000'], [$receipt['status'], $receipt['subtotal'], $receipt['lines'][0]['rejected_quantity']]);

        // Nothing posted: stock, order, payable, journal, VAT register; no returns or landed cost vouchers.
        $this->assertSame('0.000', $this->onHand($juice->id, $store));
        $this->assertSame(['ordered', '0.000'], [$this->getJson("/api/v1/purchasing/orders/{$order['id']}")->json('data.status'), $this->getJson("/api/v1/purchasing/orders/{$order['id']}")->json('data.lines.0.received_quantity')]);
        $this->assertSame('0.00', $this->balance($pran->id));
        $this->assertSame([], $this->getJson('/api/v1/purchasing/supplier-bills?status=all')->assertOk()->json('data'));
        $this->assertSame(0, $this->journalCount('goods_receipt', $receipt['id']));
        $day = ['date_from' => $this->today(), 'date_to' => $this->today()];
        $this->getJson('/api/v1/reports/mushak_6_1?'.http_build_query($day))->assertJsonPath('meta.totals.value', '0.00');
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/returns", ['reason' => 'x', 'lines' => [['goods_receipt_line_id' => $receipt['lines'][0]['id'], 'quantity' => '1']]])
            ->assertStatus(422)->assertJsonPath('error.code', 'RECEIPT_AWAITING_INSPECTION');
        $this->postJson('/api/v1/purchasing/landed-cost-vouchers', [
            'branch_id' => $branch->id, 'voucher_date' => $this->today(), 'charge_supplier_id' => $pran->id, 'receipt_ids' => [$receipt['id']],
            'charges' => [['type' => 'freight', 'amount' => '5', 'allocation' => 'value']],
        ])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['receipt_ids.0']]]);

        // The list filters by status.
        $this->assertSame([$receipt['id']], array_column($this->getJson('/api/v1/purchasing/receipts?status=awaiting_inspection')->assertOk()->json('data'), 'id'));
        $this->getJson('/api/v1/purchasing/receipts?status=posted')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/purchasing/receipts?status=draft')->assertStatus(422);

        // Permissions: purchases.inspect (the cashier and the accountant have none).
        $inspection = ['lines' => [['line_id' => $receipt['lines'][0]['id'], 'rejected_quantity' => '4', 'rejection_reason' => 'short_expiry', 'rejection_note' => 'Expires next week']]];
        $this->actingAsUser($cashier)->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", $inspection)->assertForbidden();
        $this->actingAsUser($accountant)->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", $inspection)->assertForbidden();
        $this->actingAsUser($stockManager)->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", ['lines' => [['line_id' => $receipt['lines'][0]['id'], 'rejected_quantity' => '4']]])
            ->assertStatus(422)->assertJsonPath('error.details', ['lines.0.rejection_reason' => ['Choose why the goods were rejected.']]);
        $this->actingAsUser($admin)->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", ['lines' => [['line_id' => (string) Str::uuid(), 'rejected_quantity' => '1', 'rejection_reason' => 'other']]])
            ->assertStatus(422)->assertJsonPath('error.details', ['lines.0.line_id' => ['This line is not on the receipt.']]);

        // Inspected: posted exactly like a one-step receipt with 4 rejected.
        $posted = $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", $inspection)->assertOk()->json('data');
        $this->assertSame(['posted', $receipt['number'], '120.00', '18.00', '148.00'], [$posted['status'], $posted['number'], $posted['subtotal'], $posted['tax_total'], $posted['payable_total']]);
        $this->assertSame(['10.000', '4.000', '6.000', 'short_expiry', 'Expires next week', '21.6667'], [
            $posted['lines'][0]['quantity'], $posted['lines'][0]['rejected_quantity'], $posted['lines'][0]['accepted_quantity'],
            $posted['lines'][0]['rejection_reason'], $posted['lines'][0]['rejection_note'], $posted['lines'][0]['landed_unit_cost'],
        ]);
        $this->assertSame($receipt['lines'][0]['id'], $posted['lines'][0]['id']);
        $this->assertSame('6.000', $this->onHand($juice->id, $store));
        $this->assertSame(['partially_received', '6.000'], [$this->getJson("/api/v1/purchasing/orders/{$order['id']}")->json('data.status'), $this->getJson("/api/v1/purchasing/orders/{$order['id']}")->json('data.lines.0.received_quantity')]);
        $this->assertSame('148.00', $this->balance($pran->id));
        $this->assertSame(['dr inventory 130.00', 'dr vat_input 18.00', "cr payables 148.00 supplier:{$pran->id}"], $this->journalLines('goods_receipt', $receipt['id'], branchId: $branch->id));
        $this->getJson('/api/v1/reports/mushak_6_1?'.http_build_query($day))->assertOk()->assertJsonPath('meta.totals.value', '120.00');
        $this->assertTrue(AuditLog::query()->withoutGlobalScopes()->where('action', 'goods_receipt.inspected')->where('subject_id', $receipt['id'])->exists());

        // Idempotent: inspecting again changes nothing.
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", ['lines' => []])->assertOk()
            ->assertJsonPath('data.status', 'posted')->assertJsonPath('data.lines.0.rejected_quantity', '4.000');
        $this->assertSame('6.000', $this->onHand($juice->id, $store));
        $this->assertSame(1, $this->journalCount('goods_receipt', $receipt['id']));
        // A posted receipt cannot be discarded.
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/discard")->assertStatus(409)->assertJsonPath('error.code', 'RECEIPT_POSTED');
    }

    public function test_a_receipt_awaiting_inspection_can_be_discarded(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]);
        $this->actingAsUser($admin);
        $this->requireInspection();
        $receipt = $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '5', 'unit_cost' => '10']], ['supplier_invoice_number' => 'INV-1'])
            ->assertCreated()->json('data');

        $this->actingAsUser($accountant)->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/discard")->assertForbidden();
        $this->actingAsUser($admin)->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/discard")->assertOk()->assertJsonPath('data.discarded', true);
        $this->getJson("/api/v1/purchasing/receipts/{$receipt['id']}")->assertNotFound();
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect")->assertNotFound();
        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'goods_receipt.discarded')->where('subject_id', $receipt['id'])->firstOrFail();
        $this->assertSame($receipt['number'], $audit->old_values['number']);
        // The supplier invoice number is free again; with the setting off, receipts post at once.
        $this->requireInspection(false);
        $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '5', 'unit_cost' => '10']], ['supplier_invoice_number' => 'INV-1'])
            ->assertCreated()->assertJsonPath('data.status', 'posted');
        $this->assertSame('5.000', $this->onHand($juice->id, $store));
    }

    public function test_inspecting_serial_tracked_lines_names_the_accepted_serials(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store] = $this->procurementWorld();
        $phone = $this->stockedVariant($org, 'Phone', ['track_serials' => true]);
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $this->requireInspection();
        $receipt = $this->receive($pran->id, $store, [['variant_id' => $phone->id, 'quantity' => '3', 'unit_cost' => '15000', 'serials' => ['S-1', 'S-2', 'S-3']]])->assertCreated()->json('data');
        $this->assertSame(0, DB::table('serial_numbers')->count());
        $lineId = $receipt['lines'][0]['id'];

        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", ['lines' => [['line_id' => $lineId, 'rejected_quantity' => '1', 'rejection_reason' => 'damaged', 'serials' => ['S-1', 'S-9']]]])
            ->assertStatus(422)->assertJsonPath('error.details', ['lines.0.serials' => ['Serial S-9 was not delivered on this line.']]);
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", ['lines' => [['line_id' => $lineId, 'rejected_quantity' => '1', 'rejection_reason' => 'damaged']]])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['lines.0.serials']]]);
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", ['lines' => [['line_id' => $lineId, 'rejected_quantity' => '1', 'rejection_reason' => 'damaged', 'serials' => ['S-1', 's-3']]]])
            ->assertOk()->assertJsonPath('data.lines.0.serials', ['S-1', 's-3']);
        $this->assertSame(2, DB::table('serial_numbers')->where('status', 'in_stock')->count());
        $this->assertSame('2.000', $this->onHand($phone->id, $store));
    }

    public function test_the_rejection_note(): void
    {
        $pdf = $this->fakePdfRenderer();
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran', ['tax_number' => '000123456-0101']);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]);
        $this->actingAsUser($admin);
        $order = $this->placedOrder($pran->id, $store, $juice->id);
        $receipt = $this->receive($pran->id, $store, [[
            'variant_id' => $juice->id, 'purchase_order_line_id' => $order['lines'][0]['id'], 'quantity' => '10', 'unit_cost' => '20',
            'rejected_quantity' => '3', 'rejection_reason' => 'damaged', 'rejection_note' => 'Crushed cartons',
        ]], ['purchase_order_id' => $order['id'], 'supplier_invoice_number' => 'INV-77'])->assertCreated()->json('data');

        $this->get("/api/v1/purchasing/receipts/{$receipt['id']}/rejection-note")->assertOk()
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertHeader('Content-Disposition', 'inline; filename="rejection-note-'.$receipt['number'].'-'.Str::slug($pran->code).'.pdf"');
        $html = $pdf->lastHtml();
        foreach (['Rejection note', $receipt['number'], 'Pran', '000123456-0101', $order['number'], 'INV-77', 'Mango Juice', '10', '7', '3', 'Damaged', 'Crushed cartons', 'Returned to (driver)', 'Checked by (store)'] as $text) {
            $this->assertStringContainsString($text, $html);
        }

        // Nothing rejected: no note.
        $plain = $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '20']])->assertCreated()->json('data');
        $this->getJson("/api/v1/purchasing/receipts/{$plain['id']}/rejection-note")->assertStatus(422)->assertJsonPath('error.code', 'NO_REJECTIONS');

        // purchases.view.
        $this->actingAsUser($accountant)->get("/api/v1/purchasing/receipts/{$receipt['id']}/rejection-note")->assertOk();
        $this->actingAsUser($cashier)->get("/api/v1/purchasing/receipts/{$receipt['id']}/rejection-note")->assertForbidden();
    }

    public function test_quality_rate_and_score(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-06-14 20:00:00', 'UTC'));
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $at = fn (string $date, string $rejected) => $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'invoice_date' => $date,
            'lines' => [array_filter(['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '10', 'tax_rate' => '0', 'rejected_quantity' => $rejected, 'rejection_reason' => $rejected === '0' ? null : 'damaged'])],
        ])->assertCreated()->json('data');
        $damaged = $at('2026-05-10', '2');
        $at('2026-05-20', '0');
        // Awaiting inspection: not counted.
        $this->requireInspection();
        $at('2026-06-01', '0');

        $row = $this->getJson('/api/v1/purchasing/supplier-performance?date_from=2026-05-01&date_to=2026-06-15')->assertOk()->json('data.0');
        // 18 accepted of 20 delivered; spend 180.00 (the awaiting receipt is not counted).
        $this->assertSame(['90.00', '20.000', '2.000', '180.00', '0.00'], [$row['quality_rate'], $row['delivered_quantity'], $row['rejected_quantity'], $row['spend'], $row['return_rate']]);
        // Returns (100) weigh 8, quality (90) 7: (800 + 630) ÷ 15 = 95.33 → 95.
        $this->assertSame(['returns' => 8, 'quality' => 7], $row['score_weights']);
        $this->assertSame(['100.00', '90.00'], [$row['score_components']['returns'], $row['score_components']['quality']]);
        $this->assertSame('95', $row['score']);

        $detail = $this->getJson("/api/v1/purchasing/suppliers/{$pran->id}/performance?date_from=2026-05-01&date_to=2026-06-15")->assertOk()->json('data');
        $this->assertSame('90.00', $detail['metrics']['quality_rate']);
        $this->assertCount(1, $detail['rejections']);
        $this->assertSame(['2026-05-10', $damaged['number'], 'Mango Juice', '10.000', '2.000', 'damaged', 'Damaged'], [
            $detail['rejections'][0]['date'], $detail['rejections'][0]['goods_receipt']['number'], $detail['rejections'][0]['variant']['product_name'],
            $detail['rejections'][0]['delivered_quantity'], $detail['rejections'][0]['rejected_quantity'],
            $detail['rejections'][0]['rejection_reason'], $detail['rejections'][0]['rejection_reason_label'],
        ]);
    }

    public function test_tenant_isolation(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $this->requireInspection();
        $receipt = $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '5', 'unit_cost' => '10']])->assertCreated()->json('data');

        ['admin' => $outsider, 'org' => $other, 'store' => $otherStore, 'variant' => $otherJuice] = $this->procurementWorld('Other Retail');
        $this->actingAsUser($outsider);
        $this->getJson("/api/v1/purchasing/receipts/{$receipt['id']}")->assertNotFound();
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", ['lines' => []])->assertNotFound();
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/discard")->assertNotFound();
        $this->getJson("/api/v1/purchasing/receipts/{$receipt['id']}/rejection-note")->assertNotFound();
        $this->getJson('/api/v1/purchasing/receipts?status=awaiting_inspection')->assertOk()->assertJsonCount(0, 'data');
        // The other organization's setting is its own: its receipts post at once.
        $otherSupplier = $this->supplier($other, 'Pran');
        $this->receive($otherSupplier->id, $otherStore, [['variant_id' => $otherJuice->id, 'quantity' => '1', 'unit_cost' => '10']])->assertCreated()->assertJsonPath('data.status', 'posted');

        $this->actingAsUser($admin);
        $this->getJson("/api/v1/purchasing/receipts/{$receipt['id']}")->assertOk()->assertJsonPath('data.status', 'awaiting_inspection');
    }
}
