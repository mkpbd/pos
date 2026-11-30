<?php

namespace App\Modules\Inventory\Tests\Feature;

use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * SC6 §2: the near-expiry worklist (days, expired rows, value at cost, last supplier, export).
 */
class NearExpiryTest extends TestCase
{
    use BuildsProcurement, RefreshDatabase;

    /**
     * @param  list<array<string, mixed>>  $lines
     */
    private function receive(string $supplierId, string $store, array $lines): void
    {
        $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $supplierId, 'store_id' => $store, 'invoice_date' => now()->toDateString(), 'lines' => $lines,
        ])->assertCreated();
    }

    public function test_the_worklist_lists_expiring_and_expired_batches_with_value_and_last_supplier(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-10 06:00:00', 'UTC'));
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store] = $this->procurementWorld();
        $napa = $this->stockedVariant($org, 'Napa 500mg', ['track_batches' => true]);
        $pran = $this->supplier($org, 'Pran');
        $square = $this->supplier($org, 'Square');
        $this->actingAsUser($admin);
        $batch = fn (string $number, string $expires, string $quantity) => ['variant_id' => $napa->id, 'quantity' => $quantity, 'unit_cost' => '2.00', 'batch_number' => $number, 'expires_on' => $expires];
        $this->receive($pran->id, $store, [$batch('SOON', '2026-11-25', '10'), $batch('GONE', '2026-11-12', '4'), $batch('LATER', '2027-01-30', '6')]);
        $this->travelTo(CarbonImmutable::parse('2026-11-11 06:00:00', 'UTC'));
        $this->receive($square->id, $store, [$batch('SOON', '2026-11-25', '5')]);

        // Today in Dhaka: 2026-11-15. Default days = the expiry alert days (30).
        $this->travelTo(CarbonImmutable::parse('2026-11-15 06:00:00', 'UTC'));
        $response = $this->getJson('/api/v1/inventory/near-expiry')->assertOk()
            ->assertJsonPath('meta.days', 30)->assertJsonPath('meta.today', '2026-11-15')->assertJsonPath('meta.count', 2)->assertJsonPath('meta.total_value', '38.00');
        $rows = $response->json('data');
        $this->assertSame(['GONE', 'SOON'], array_column(array_column($rows, 'batch'), 'batch_number'));
        $this->assertSame([-3, 10], array_column($rows, 'days_left'));
        $this->assertSame([true, false], array_column($rows, 'is_expired'));
        $this->assertSame(['4.000', '15.000'], array_column($rows, 'quantity'));
        $this->assertSame(['8.00', '30.00'], array_column($rows, 'value'));
        $this->assertSame(['Pran', 'Square'], array_column(array_column($rows, 'supplier'), 'name'), 'the latest receipt of the batch');
        $this->assertSame('Main Store', $rows[0]['store']['name']);
        $this->assertSame('Napa 500mg', $rows[0]['variant']['product_name']);

        $this->getJson('/api/v1/inventory/near-expiry?days=90')->assertJsonPath('meta.count', 3);
        $this->getJson('/api/v1/inventory/near-expiry?days=0')->assertJsonCount(1, 'data');
        $this->getJson("/api/v1/inventory/near-expiry?supplier_id={$square->id}")->assertJsonCount(1, 'data')->assertJsonPath('data.0.batch.batch_number', 'SOON');
        $this->getJson("/api/v1/inventory/near-expiry?supplier_id={$pran->id}&days=90")->assertJsonCount(2, 'data');
        $north = $this->createBranch($org, 'NORTH');
        $this->getJson('/api/v1/inventory/near-expiry?store_id='.$north->stores()->firstOrFail()->id)->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/inventory/near-expiry?days=-1')->assertStatus(422);
        $this->patchJson('/api/v1/settings/alerts', ['expiry_alert_days' => 7])->assertOk();
        $this->getJson('/api/v1/inventory/near-expiry')->assertJsonPath('meta.days', 7)->assertJsonCount(1, 'data');

        $export = $this->get('/api/v1/inventory/near-expiry?export=xlsx&days=90')->assertOk();
        $this->assertStringContainsString('near-expiry', (string) $export->headers->get('content-disposition'));

        // Without products.view_cost: no values. Other branches and organizations see nothing.
        $online = $this->createUserWithRole($org, SystemRole::OnlineStoreManager, [$branch->id]);
        $this->actingAsUser($online)->getJson('/api/v1/inventory/near-expiry')->assertOk()
            ->assertJsonPath('data.0.value', null)->assertJsonPath('data.0.unit_cost', null)->assertJsonPath('meta.total_value', null);
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::InventoryManager, [$north->id]))->getJson('/api/v1/inventory/near-expiry')->assertJsonCount(0, 'data');
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]))->getJson('/api/v1/inventory/near-expiry')->assertForbidden();
        ['admin' => $rival] = $this->provisionTenant('Rival');
        $this->actingAsUser($rival)->getJson('/api/v1/inventory/near-expiry?days=365')->assertOk()->assertJsonCount(0, 'data');
    }
}
