<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC4b §1–§2: the whole-bill discount on goods receipts (and what follows from it: stock cost,
 * returns, journal, VAT register, purchases report, bills, the document) and the receipt ↔
 * purchase order price check with its approval and tolerance setting.
 */
class BillDiscountPriceCheckTest extends TestCase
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

    private function averageCost(Organization $org, string $store, string $variantId): string
    {
        return $this->inTenant($org, fn () => StockLevel::query()->where('store_id', $store)->where('variant_id', $variantId)->firstOrFail()->average_cost);
    }

    private function balance(string $supplierId): string
    {
        return $this->getJson("/api/v1/purchasing/supplier-balances?supplier_ids[]={$supplierId}")->assertOk()->json("data.{$supplierId}");
    }

    public function test_a_bill_discount_is_spread_over_the_lines_before_vat_and_everything_follows(): void
    {
        $pdf = $this->fakePdfRenderer();
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $tea = $this->stockedVariant($org, 'Tea');
        $this->postFrom($org);
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);

        // Nets 200 (15 % VAT) and 60 (no VAT); 10 % of 260 = 26 → 20 + 6.
        $receipt = $this->receive($pran->id, $store, [
            ['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '20', 'tax_rate' => '15'],
            ['variant_id' => $tea->id, 'quantity' => '5', 'unit_cost' => '12', 'tax_rate' => '0'],
        ], ['bill_discount' => ['type' => 'percent', 'value' => '10']])->assertCreated()->json('data');

        $this->assertSame(['percent', '10.0000', '26.00'], [$receipt['bill_discount_type'], $receipt['bill_discount_value'], $receipt['bill_discount_total']]);
        $this->assertSame(['234.00', '27.00', '261.00', '234.00', '261.00'], [$receipt['subtotal'], $receipt['tax_total'], $receipt['total'], $receipt['landed_total'], $receipt['payable_total']]);
        $lines = collect($receipt['lines'])->keyBy(fn (array $l) => $l['variant']['product_name']);
        $this->assertSame(['20.00', '180.00', '27.00', '18.0000', '18.0000'], [$lines['Mango Juice']['bill_discount_amount'], $lines['Mango Juice']['line_subtotal'], $lines['Mango Juice']['line_tax'], $lines['Mango Juice']['effective_unit_cost'], $lines['Mango Juice']['landed_unit_cost']]);
        $this->assertSame(['6.00', '54.00', '0.00', '10.8000'], [$lines['Tea']['bill_discount_amount'], $lines['Tea']['line_subtotal'], $lines['Tea']['line_tax'], $lines['Tea']['effective_unit_cost']]);
        $this->assertNull($lines['Tea']['ordered_unit_cost']);
        $this->assertNull($lines['Tea']['price_variance_percent']);
        $this->assertSame([], $receipt['warnings']);

        // Weighted-average cost uses the discounted cost.
        $this->assertSame('18.0000', $this->averageCost($org, $store, $juice->id));
        $this->assertSame('10.8000', $this->averageCost($org, $store, $tea->id));

        // Journal: inventory at the discounted value, input VAT on the discounted value.
        $this->assertSame(['dr inventory 234.00', 'dr vat_input 27.00', "cr payables 261.00 supplier:{$pran->id}"],
            $this->journalLines('goods_receipt', $receipt['id'], branchId: $branch->id));

        // SC4a: the bill is the payable total.
        $bill = collect($this->getJson('/api/v1/purchasing/supplier-bills?status=all')->assertOk()->json('data'))->firstWhere('number', $receipt['number']);
        $this->assertSame('261.00', $bill['amount']);

        // Mushak 6.1 and the purchases report show the discounted values.
        $day = ['date_from' => $this->today(), 'date_to' => $this->today()];
        $this->getJson('/api/v1/reports/mushak_6_1?'.http_build_query($day))->assertOk()
            ->assertJsonPath('meta.totals', ['value' => '234.00', 'sd' => '0.00', 'vat' => '27.00', 'total' => '261.00']);
        $purchases = $this->getJson('/api/v1/reports/purchases?'.http_build_query($day))->assertOk();
        $this->assertSame(['234.00', '27.00'], [$purchases->json('data.0.goods'), $purchases->json('data.0.tax')]);

        // The document shows the discount line.
        $this->get("/api/v1/purchasing/receipts/{$receipt['id']}/pdf")->assertOk();
        foreach (['Goods before bill discount', '260.00', 'Bill discount (10 %)', '-26.00', '234.00', '261.00'] as $text) {
            $this->assertStringContainsString($text, $pdf->lastHtml());
        }

        // Returning everything exactly reverses the receipt.
        $return = $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/returns", [
            'reason' => 'Wrong delivery', 'lines' => [
                ['goods_receipt_line_id' => $lines['Mango Juice']['id'], 'quantity' => '10'],
                ['goods_receipt_line_id' => $lines['Tea']['id'], 'quantity' => '5'],
            ],
        ])->assertCreated()->json('data');
        $this->assertSame(['234.00', '27.00', '261.00'], [$return['subtotal'], $return['tax_total'], $return['total']]);
        $this->assertSame(["dr payables 261.00 supplier:{$pran->id}", 'cr inventory 234.00', 'cr vat_input 27.00'], $this->journalLines('purchase_return', $return['id'], branchId: $branch->id));
        $this->assertSame('0.00', $this->balance($pran->id));
        $this->getJson('/api/v1/reports/mushak_6_1?'.http_build_query($day))->assertJsonPath('meta.totals', ['value' => '0.00', 'sd' => '0.00', 'vat' => '0.00', 'total' => '0.00']);
    }

    public function test_the_last_return_of_a_line_takes_what_is_left_so_rounding_never_leaves_a_balance(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);

        // 300 × 1.01 = 303.00 − 1.00 = 302.00 (+ 15 % = 45.30); effective 302 ÷ 300 = 1.0067 (× 300 would be 302.01).
        $receipt = $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '300', 'unit_cost' => '1.01', 'tax_rate' => '15']],
            ['bill_discount' => ['type' => 'amount', 'value' => '1']])->assertCreated()->json('data');
        $this->assertSame(['1.0067', '302.00', '45.30', '347.30'], [$receipt['lines'][0]['effective_unit_cost'], $receipt['subtotal'], $receipt['tax_total'], $receipt['payable_total']]);
        $return = fn (string $qty) => $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/returns", [
            'reason' => 'Damaged', 'lines' => [['goods_receipt_line_id' => $receipt['lines'][0]['id'], 'quantity' => $qty]],
        ])->assertCreated()->json('data');

        $first = $return('100'); // 100.67 + 15.10
        $this->assertSame(['100.67', '15.10', '115.77'], [$first['subtotal'], $first['tax_total'], $first['total']]);
        $last = $return('200'); // what is left: 302.00 − 100.67, 45.30 − 15.10
        $this->assertSame(['201.33', '30.20', '231.53'], [$last['subtotal'], $last['tax_total'], $last['total']]);
        $this->assertSame('0.00', $this->balance($pran->id));
    }

    public function test_bill_discount_validation(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $line = [['variant_id' => $juice->id, 'quantity' => '2', 'unit_cost' => '10', 'tax_rate' => '15']];

        $this->receive($pran->id, $store, $line, ['bill_discount' => ['type' => 'amount', 'value' => '20.01']])->assertStatus(422)
            ->assertJsonPath('error.details', ['bill_discount.value' => ["The bill discount cannot be more than the lines' total (20.00)."]]);
        $this->receive($pran->id, $store, $line, ['bill_discount' => ['type' => 'percent', 'value' => '100.01']])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['bill_discount.value']]]);
        $this->receive($pran->id, $store, $line, ['bill_discount' => ['type' => 'amount', 'value' => '1.001']])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['bill_discount.value']]]);
        $this->receive($pran->id, $store, $line, ['bill_discount' => ['type' => 'fixed', 'value' => '1']])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['bill_discount.type']]]);
        $this->receive($pran->id, $store, $line, ['bill_discount' => ['type' => 'amount', 'value' => '-1']])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['bill_discount.value']]]);

        // The whole bill: a free delivery, no VAT.
        $free = $this->receive($pran->id, $store, $line, ['bill_discount' => ['type' => 'amount', 'value' => '20']])->assertCreated()->json('data');
        $this->assertSame(['0.00', '0.00', '0.00', '0.0000'], [$free['subtotal'], $free['tax_total'], $free['payable_total'], $free['lines'][0]['effective_unit_cost']]);
        // No bill discount: nothing stored.
        $plain = $this->receive($pran->id, $store, $line)->assertCreated()->json('data');
        $this->assertSame([null, null, '0.00', '20.00'], [$plain['bill_discount_type'], $plain['bill_discount_value'], $plain['bill_discount_total'], $plain['subtotal']]);
    }

    /**
     * An order for 10 × 20 at 10 % discount (ordered net 18.00), placed.
     *
     * @return array<string, mixed>
     */
    private function placedOrder(string $supplierId, string $store, string $variantId): array
    {
        $order = $this->draftOrder($supplierId, $store, [['variant_id' => $variantId, 'quantity' => '10', 'unit_cost' => '20', 'discount_percent' => '10']]);
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/place")->assertOk();

        return $order;
    }

    public function test_prices_above_the_order_tolerance_need_an_approval(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $stockManager = $this->createUserWithRole($org, SystemRole::InventoryManager, [$branch->id]);
        $this->actingAsUser($admin);
        $order = $this->placedOrder($pran->id, $store, $juice->id);
        $receiveAt = fn (string $qty, string $cost, array $extra = []) => $this->receive($pran->id, $store,
            [['variant_id' => $juice->id, 'purchase_order_line_id' => $order['lines'][0]['id'], 'quantity' => $qty, 'unit_cost' => $cost]],
            $extra + ['purchase_order_id' => $order['id']]);

        // Within tolerance (2 %): 20.40 − 10 % = 18.36 → +2.00 %.
        $within = $receiveAt('2', '20.40')->assertCreated()->json('data');
        $this->assertSame(['18.0000', '2.00'], [$within['lines'][0]['ordered_unit_cost'], $within['lines'][0]['price_variance_percent']]);
        $this->assertNull($within['variance_approved_by']);

        // Over: 20.50 − 10 % = 18.45 → +2.50 %.
        $expected = ['tolerance_percent' => '2.00', 'lines' => [['line' => 0, 'variant_id' => $juice->id, 'ordered' => '18.0000', 'received' => '18.4500', 'variance_percent' => '2.50']]];
        $receiveAt('2', '20.50')->assertStatus(422)->assertJsonPath('error.code', 'PRICE_VARIANCE')->assertJsonPath('error.details', $expected);
        // A user without purchases.approve cannot approve, flag or not.
        $this->actingAsUser($stockManager);
        $receiveAt('2', '20.50', ['approve_variance' => true])->assertStatus(422)->assertJsonPath('error.code', 'PRICE_VARIANCE');
        $this->getJson("/api/v1/purchasing/orders/{$order['id']}")->assertJsonPath('data.lines.0.received_quantity', '2.000');

        // With purchases.approve and the flag it posts; the approver is stored and audited.
        $this->actingAsUser($admin);
        $approved = $receiveAt('2', '20.50', ['approve_variance' => true])->assertCreated()->json('data');
        $this->assertSame(['id' => $admin->id, 'name' => $admin->name], $approved['variance_approved_by']);
        $this->assertNotNull($approved['variance_approved_at']);
        $this->assertSame('2.50', $approved['lines'][0]['price_variance_percent']);
        $this->getJson("/api/v1/purchasing/receipts/{$approved['id']}")->assertOk()
            ->assertJsonPath('data.variance_approved_by.id', $admin->id)
            ->assertJsonPath('data.lines.0.ordered_unit_cost', '18.0000');
        $audit = AuditLog::query()->withoutGlobalScopes()->where('subject_id', $approved['id'])->where('action', 'goods_receipt.price_variance_approved')->sole();
        $this->assertSame($admin->id, $audit->user_id);
        $this->assertEquals($expected['lines'], $audit->new_values['lines']); // jsonb: key order not kept

        // A lower price is fine (and recorded): 15 − 10 % = 13.50 → −25.00 %.
        $lower = $receiveAt('1', '15')->assertCreated()->json('data');
        $this->assertSame('-25.00', $lower['lines'][0]['price_variance_percent']);
        $this->assertNull($lower['variance_approved_by']);
        $this->getJson("/api/v1/purchasing/orders/{$order['id']}")->assertJsonPath('data.lines.0.received_quantity', '5.000');
    }

    public function test_the_tolerance_setting(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $stockManager = $this->createUserWithRole($org, SystemRole::InventoryManager, [$branch->id]);
        $this->actingAsUser($admin);

        $this->getJson('/api/v1/purchasing/approval-settings')->assertOk()->assertJsonPath('data.price_tolerance_percent', '2.00');
        foreach (['-1', '100.01', '1.234', 'abc'] as $bad) {
            $this->patchJson('/api/v1/purchasing/approval-settings', ['price_tolerance_percent' => $bad])->assertStatus(422)
                ->assertJsonStructure(['error' => ['details' => ['price_tolerance_percent']]]);
        }
        $this->actingAsUser($stockManager)->patchJson('/api/v1/purchasing/approval-settings', ['price_tolerance_percent' => '5'])->assertForbidden();
        $this->actingAsUser($admin)->patchJson('/api/v1/purchasing/approval-settings', ['price_tolerance_percent' => '5'])->assertOk()
            ->assertJsonPath('data.price_tolerance_percent', '5.00')->assertJsonPath('data.manager_limit', '100000.00');
        $this->assertSame(['price_tolerance_percent' => '5.00'], array_intersect_key(
            AuditLog::query()->withoutGlobalScopes()->where('action', 'purchase_approval_settings.updated')->latest('created_at')->firstOrFail()->new_values,
            ['price_tolerance_percent' => true],
        ));

        // +2.50 % is now within the tolerance.
        $order = $this->placedOrder($pran->id, $store, $juice->id);
        $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'purchase_order_line_id' => $order['lines'][0]['id'], 'quantity' => '2', 'unit_cost' => '20.50']],
            ['purchase_order_id' => $order['id']])->assertCreated()->assertJsonPath('data.lines.0.price_variance_percent', '2.50');
    }

    public function test_a_direct_receipt_above_the_catalog_price_only_warns(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $this->catalogRow($pran->id, $juice->id, ['unit_cost' => '18']);

        $receipt = $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '20']])->assertCreated()->json('data');
        $this->assertSame([[
            'code' => 'ABOVE_CATALOG_PRICE', 'line' => 0, 'variant_id' => $juice->id, 'catalog_unit_cost' => '18.0000', 'received' => '20.0000',
            'variance_percent' => '11.11', 'message' => "Mango Juice: 20.0000 is 11.11 % above the supplier's catalog price 18.0000.",
        ]], $receipt['warnings']);
        $this->assertNull($receipt['lines'][0]['ordered_unit_cost']);
        $this->assertNull($receipt['lines'][0]['price_variance_percent']);

        // Within the tolerance (18.30 = +1.67 %), or below: no warning.
        $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '18.30']])->assertCreated()->assertJsonPath('data.warnings', []);
        $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '10']])->assertCreated()->assertJsonPath('data.warnings', []);
    }
}
