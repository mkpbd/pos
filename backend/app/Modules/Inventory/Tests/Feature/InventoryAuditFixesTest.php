<?php

namespace App\Modules\Inventory\Tests\Feature;

use App\Modules\Branches\Infrastructure\Models\Store;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Module audit 4 (docs/audit/modules/inventory-audit.md): IN-01 – IN-04, a retry sent with the
 * same Idempotency-Key replays the first answer instead of moving stock again.
 */
class InventoryAuditFixesTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    private function onHand(string $variantId, string $storeId): string
    {
        return $this->stockRow($variantId, $storeId)['quantity'] ?? '0.000';
    }

    public function test_retried_adjustments_transfers_and_assemblies_move_stock_once(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $store = $this->mainStoreId($org);
        $north = $this->createBranch($org, 'NORTH');
        $northStore = $this->inTenant($org, fn () => Store::query()->where('branch_id', $north->id)->firstOrFail()->id);
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $this->actingAsUser($admin);
        $this->adjust($store, 'opening', ['variant_id' => $juice->id, 'quantity' => '100', 'unit_cost' => '10']);

        // IN-01
        $adjustment = ['store_id' => $store, 'reason' => 'correction', 'lines' => [['variant_id' => $juice->id, 'quantity' => '5', 'unit_cost' => '10']]];
        $number = $this->postJson('/api/v1/inventory/adjustments', $adjustment, ['Idempotency-Key' => 'adjust-key-1'])->assertCreated()->json('data.number');
        $this->postJson('/api/v1/inventory/adjustments', $adjustment, ['Idempotency-Key' => 'adjust-key-1'])
            ->assertCreated()->assertHeader('Idempotent-Replayed', 'true')->assertJsonPath('data.number', $number);
        $this->assertSame('105.000', $this->onHand($juice->id, $store));
        // Still accepted without a key (older API clients).
        $this->postJson('/api/v1/inventory/adjustments', $adjustment)->assertCreated();
        $this->assertSame('110.000', $this->onHand($juice->id, $store));

        // IN-02: transfer and request
        $transfer = ['from_store_id' => $store, 'to_store_id' => $northStore, 'lines' => [['variant_id' => $juice->id, 'quantity' => '7']]];
        $sent = $this->postJson('/api/v1/inventory/transfers', $transfer, ['Idempotency-Key' => 'transfer-key-1'])->assertCreated()->json('data');
        $this->postJson('/api/v1/inventory/transfers', $transfer, ['Idempotency-Key' => 'transfer-key-1'])
            ->assertCreated()->assertHeader('Idempotent-Replayed', 'true')->assertJsonPath('data.number', $sent['number']);
        $this->assertSame('103.000', $this->onHand($juice->id, $store));

        $request = ['from_store_id' => $store, 'to_store_id' => $northStore, 'lines' => [['variant_id' => $juice->id, 'quantity' => '2']]];
        $asked = $this->postJson('/api/v1/inventory/transfers/requests', $request, ['Idempotency-Key' => 'request-key-1'])->assertCreated()->json('data.number');
        $this->postJson('/api/v1/inventory/transfers/requests', $request, ['Idempotency-Key' => 'request-key-1'])->assertCreated()->assertJsonPath('data.number', $asked);

        // IN-04: a retried receive replays instead of TRANSFER_NOT_IN_TRANSIT; the goods arrive once.
        $this->postJson("/api/v1/inventory/transfers/{$sent['id']}/receive", [], ['Idempotency-Key' => 'receive-key-1'])->assertOk();
        $this->postJson("/api/v1/inventory/transfers/{$sent['id']}/receive", [], ['Idempotency-Key' => 'receive-key-1'])
            ->assertOk()->assertHeader('Idempotent-Replayed', 'true');
        $this->assertSame('7.000', $this->onHand($juice->id, $northStore));

        // IN-03: assembly
        $kit = $this->stockedVariant($org, 'Juice pair');
        $this->putJson("/api/v1/products/variants/{$kit->id}/components", ['components' => [['variant_id' => $juice->id, 'quantity' => '2']]])->assertOk();
        $assembly = ['store_id' => $store, 'kind' => 'assemble', 'kit_variant_id' => $kit->id, 'quantity' => '3', 'notes' => null];
        $built = $this->postJson('/api/v1/inventory/assemblies', $assembly, ['Idempotency-Key' => 'assembly-key-1'])->assertCreated()->json('data.number');
        $this->postJson('/api/v1/inventory/assemblies', $assembly, ['Idempotency-Key' => 'assembly-key-1'])
            ->assertCreated()->assertHeader('Idempotent-Replayed', 'true')->assertJsonPath('data.number', $built);
        $this->assertSame('3.000', $this->onHand($kit->id, $store));
        $this->assertSame('97.000', $this->onHand($juice->id, $store));
    }

    public function test_a_retried_stocktake_step_replays(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $store = $this->mainStoreId($org);
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $this->actingAsUser($admin);

        $id = $this->postJson('/api/v1/inventory/stocktakes', ['store_id' => $store, 'scope' => 'products', 'scope_ids' => [$juice->product_id]])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/inventory/stocktakes/{$id}/cancel", [], ['Idempotency-Key' => 'stocktake-key-1'])->assertOk();
        $this->postJson("/api/v1/inventory/stocktakes/{$id}/cancel", [], ['Idempotency-Key' => 'stocktake-key-1'])
            ->assertOk()->assertHeader('Idempotent-Replayed', 'true');
        // Without a key the status check still answers (unchanged behaviour).
        $this->postJson("/api/v1/inventory/stocktakes/{$id}/cancel")->assertStatus(409);
    }
}
