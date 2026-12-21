<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Purchasing\Application\Actions\SavePurchaseOrder;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrder;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Suppliers\Infrastructure\Models\Supplier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Module audit 3a (docs/audit/modules/purchasing-core-audit.md): PU-01 – PU-04.
 */
class PurchasingAuditFixesTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    /**
     * @return array<string, mixed>
     */
    private function world(): array
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $variant = $this->stockedVariant($org);
        $store = $this->mainStoreId($org);
        $supplier = app(TenantContext::class)->runAs($org->id, fn () => Supplier::query()->create(['code' => 'SUP-1', 'name' => 'Pran', 'payment_terms_days' => 30]));
        $this->actingAsUser($admin);

        return compact('admin', 'org', 'variant', 'store', 'supplier');
    }

    private function stock(string $variantId, string $storeId): string
    {
        return $this->stockRow($variantId, $storeId)['quantity'] ?? '0';
    }

    public function test_a_retried_receipt_and_its_returns_post_once(): void
    {
        ['variant' => $variant, 'store' => $store, 'supplier' => $supplier] = $this->world();
        $receipt = ['supplier_id' => $supplier->id, 'store_id' => $store, 'invoice_date' => now()->toDateString(),
            'lines' => [['variant_id' => $variant->id, 'quantity' => '10', 'unit_cost' => '12', 'tax_rate' => '0']]];

        $first = $this->postJson('/api/v1/purchasing/receipts', $receipt, ['Idempotency-Key' => 'receipt-key-1'])->assertCreated();
        $this->postJson('/api/v1/purchasing/receipts', $receipt, ['Idempotency-Key' => 'receipt-key-1'])
            ->assertCreated()->assertHeader('Idempotent-Replayed', 'true')->assertJsonPath('data.number', $first->json('data.number'));
        $this->assertSame('10.000', $this->stock($variant->id, $store));
        $this->getJson('/api/v1/purchasing/supplier-balances?supplier_ids[]='.$supplier->id)->assertJsonPath("data.{$supplier->id}", '120.00');

        // The key stays optional for API clients that do not send one; a malformed key is refused.
        $this->postJson('/api/v1/purchasing/receipts', $receipt)->assertCreated()->assertJsonPath('data.number', 'GRN-000002');
        $this->postJson('/api/v1/purchasing/receipts', $receipt, ['Idempotency-Key' => 'x'])->assertStatus(428);
        $this->assertSame('20.000', $this->stock($variant->id, $store));

        // A return against the receipt, retried with its key.
        $body = ['reason' => 'Damaged', 'lines' => [['goods_receipt_line_id' => $first->json('data.lines.0.id'), 'quantity' => '3']]];
        $url = '/api/v1/purchasing/receipts/'.$first->json('data.id').'/returns';
        $return = $this->postJson($url, $body, ['Idempotency-Key' => 'return-key-1'])->assertCreated()->json('data.number');
        $this->postJson($url, $body, ['Idempotency-Key' => 'return-key-1'])->assertCreated()->assertHeader('Idempotent-Replayed', 'true')->assertJsonPath('data.number', $return);
        $this->assertSame('17.000', $this->stock($variant->id, $store));

        // A direct return, retried with its key.
        $direct = ['supplier_id' => $supplier->id, 'store_id' => $store, 'reason' => 'Damaged', 'notes' => null, 'lines' => [['variant_id' => $variant->id, 'quantity' => '2', 'unit_cost' => '12']]];
        $number = $this->postJson('/api/v1/purchasing/returns', $direct, ['Idempotency-Key' => 'return-key-2'])->assertCreated()->json('data.number');
        $this->postJson('/api/v1/purchasing/returns', $direct, ['Idempotency-Key' => 'return-key-2'])->assertCreated()->assertHeader('Idempotent-Replayed', 'true')->assertJsonPath('data.number', $number);
        $this->assertSame('15.000', $this->stock($variant->id, $store));
    }

    public function test_a_retried_place_replays_instead_of_failing(): void
    {
        ['variant' => $variant, 'store' => $store, 'supplier' => $supplier] = $this->world();
        $id = $this->postJson('/api/v1/purchasing/orders', ['supplier_id' => $supplier->id, 'store_id' => $store, 'order_date' => now()->toDateString(),
            'lines' => [['variant_id' => $variant->id, 'quantity' => '1', 'unit_cost' => '10', 'tax_rate' => '0']]])->json('data.id');

        $this->postJson("/api/v1/purchasing/orders/{$id}/place", [], ['Idempotency-Key' => 'place-key-1'])->assertOk()->assertJsonPath('data.status', 'ordered');
        $this->postJson("/api/v1/purchasing/orders/{$id}/place", [], ['Idempotency-Key' => 'place-key-1'])->assertOk()->assertHeader('Idempotent-Replayed', 'true');
        // Without a key the state check still answers (unchanged behaviour).
        $this->postJson("/api/v1/purchasing/orders/{$id}/place")->assertStatus(422)->assertJsonPath('error.code', 'INVALID_STATUS_CHANGE');
    }

    public function test_an_edit_read_as_draft_cannot_rewrite_a_placed_order(): void
    {
        ['admin' => $admin, 'org' => $org, 'variant' => $variant, 'store' => $store, 'supplier' => $supplier] = $this->world();
        $payload = ['supplier_id' => $supplier->id, 'store_id' => $store, 'order_date' => now()->toDateString(),
            'lines' => [['variant_id' => $variant->id, 'quantity' => '1', 'unit_cost' => '10', 'tax_rate' => '0']]];
        $id = $this->postJson('/api/v1/purchasing/orders', $payload)->json('data.id');

        // The edit read the order as a draft; someone placed it before the edit was saved.
        $stale = $this->inTenant($org, fn () => PurchaseOrder::query()->findOrFail($id));
        $this->postJson("/api/v1/purchasing/orders/{$id}/place")->assertOk();

        try {
            $this->inTenant($org, fn () => app(SavePurchaseOrder::class)($admin, $stale, ['lines' => [['variant_id' => $variant->id, 'quantity' => '500', 'unit_cost' => '10', 'tax_rate' => '0']]] + $payload));
            $this->fail('A placed order must not be rewritten.');
        } catch (BusinessRuleViolation $e) {
            $this->assertSame('PURCHASE_ORDER_LOCKED', $e->errorCode);
        }
        $this->getJson("/api/v1/purchasing/orders/{$id}")->assertJsonPath('data.status', 'ordered')->assertJsonPath('data.total', '10.00')
            ->assertJsonPath('data.lines.0.quantity', '1.000');
    }
}
