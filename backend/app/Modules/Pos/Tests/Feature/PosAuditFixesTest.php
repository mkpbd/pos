<?php

namespace App\Modules\Pos\Tests\Feature;

use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Module audit 5 (docs/audit/modules/pos-sales-audit.md), PS-01: a held cart sent twice with
 * the same Idempotency-Key is held once, so it cannot be resumed and sold twice.
 */
class PosAuditFixesTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    public function test_a_retried_hold_replays_and_leaves_one_held_cart(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $soap = $this->sellable($org, 'Soap', '10.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $soap, '5');
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]));

        $cart = ['store_id' => $store, 'lines' => [['variant_id' => $soap->id, 'quantity' => '2', 'discount' => null]], 'label' => 'Rina'];
        $key = '5a1e0c3e-1f4b-4c55-9d2a-7b8e9f001122';

        $first = $this->postJson('/api/v1/pos/held', $cart, ['Idempotency-Key' => $key])->assertCreated();
        $this->postJson('/api/v1/pos/held', $cart, ['Idempotency-Key' => $key])
            ->assertCreated()
            ->assertHeader('Idempotent-Replayed', 'true')
            ->assertJsonPath('data.id', $first->json('data.id'));
        $this->getJson('/api/v1/pos/held')->assertOk()->assertJsonCount(1, 'data');

        // The same key with a different cart is refused, not applied.
        $this->postJson('/api/v1/pos/held', ['label' => 'Other'] + $cart, ['Idempotency-Key' => $key])->assertStatus(409)->assertJsonPath('error.code', 'IDEMPOTENCY_KEY_REUSED');

        // Without a key the hold still works (older clients), and a new key holds a new cart.
        $this->postJson('/api/v1/pos/held', $cart)->assertCreated();
        $this->postJson('/api/v1/pos/held', $cart, ['Idempotency-Key' => '5a1e0c3e-1f4b-4c55-9d2a-7b8e9f003344'])->assertCreated();
        $this->getJson('/api/v1/pos/held')->assertOk()->assertJsonCount(3, 'data');
    }
}
