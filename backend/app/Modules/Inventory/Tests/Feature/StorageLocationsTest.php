<?php

namespace App\Modules\Inventory\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * SC7: storage locations, home locations of variants, the stock list location, shelf label
 * locations, stocktakes by location and the transfer put-away list.
 */
class StorageLocationsTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, ReadsExports, RefreshDatabase;

    private function location(string $store, string $code, array $extra = []): array
    {
        return $this->postJson("/api/v1/inventory/stores/{$store}/locations", ['code' => $code] + $extra)->assertCreated()->json('data');
    }

    public function test_locations_crud_with_unique_codes_and_deactivate_when_in_use(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $store = $this->mainStoreId($org);
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $this->actingAsUser($admin);

        $a = $this->location($store, 'A-01', ['name' => 'Drinks', 'zone' => 'Front']);
        $this->assertSame(10, $a['sort_order']);
        $b = $this->location($store, 'B-01', ['sort_order' => 5]);
        $this->postJson("/api/v1/inventory/stores/{$store}/locations", ['code' => 'a-01'])->assertStatus(422)
            ->assertJsonPath('error.details.code.0', 'This code is already used in this store.');
        $this->postJson("/api/v1/inventory/stores/{$store}/locations", ['code' => 'bad code'])->assertStatus(422);

        $this->getJson("/api/v1/inventory/stores/{$store}/locations")->assertOk()
            ->assertJsonPath('data.0.code', 'B-01')->assertJsonPath('data.1.code', 'A-01')->assertJsonPath('data.1.zone', 'Front');
        $this->getJson("/api/v1/inventory/stores/{$store}/locations?search=drink")->assertJsonCount(1, 'data');

        $this->patchJson("/api/v1/inventory/stores/{$store}/locations/{$b['id']}", ['code' => 'A-01'])->assertStatus(422);
        $this->patchJson("/api/v1/inventory/stores/{$store}/locations/{$b['id']}", ['code' => 'B-02', 'sort_order' => 20, 'name' => ''])->assertOk()
            ->assertJsonPath('data.code', 'B-02')->assertJsonPath('data.name', null);
        $this->assertTrue(AuditLog::query()->where('action', 'storage_location.updated')->exists());

        // In use → deactivated, not deleted; unused → deleted.
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $a['id']]]])->assertOk();
        $this->deleteJson("/api/v1/inventory/stores/{$store}/locations/{$a['id']}")->assertOk()
            ->assertJsonPath('data.deleted', false)->assertJsonPath('data.location.is_active', false)->assertJsonPath('data.location.products_count', 1);
        $this->deleteJson("/api/v1/inventory/stores/{$store}/locations/{$b['id']}")->assertOk()->assertJsonPath('data.deleted', true);
        $this->assertDatabaseMissing('storage_locations', ['id' => $b['id']]);
        $this->assertDatabaseHas('storage_locations', ['id' => $a['id'], 'is_active' => false]);
        $this->assertTrue(AuditLog::query()->where('action', 'storage_location.deleted')->exists());
    }

    public function test_generate_from_a_pattern_skips_existing_codes_and_is_capped(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->location($store, 'A-01-02');

        $result = $this->postJson("/api/v1/inventory/stores/{$store}/locations/generate", [
            'prefix' => 'A', 'aisles' => [1, 2], 'shelves' => [1, 3], 'zone' => 'Dry',
        ])->assertCreated()->json('data');
        $this->assertSame(['A-01-02'], $result['skipped']);
        $this->assertSame(['A-01-01', 'A-01-03', 'A-02-01', 'A-02-02', 'A-02-03'], array_column($result['created'], 'code'));
        $this->assertSame('Dry', $result['created'][0]['zone']);
        $this->assertGreaterThan(10, $result['created'][0]['sort_order'], 'after the existing location');

        $levels = $this->postJson("/api/v1/inventory/stores/{$store}/locations/generate", ['prefix' => 'C', 'aisles' => [1, 1], 'shelves' => [2, 2], 'levels' => [1, 2]])
            ->assertCreated()->json('data.created');
        $this->assertSame(['C-01-02-01', 'C-01-02-02'], array_column($levels, 'code'));

        // 10 × 10 × 6 = 600 > 500.
        $this->postJson("/api/v1/inventory/stores/{$store}/locations/generate", ['prefix' => 'D', 'aisles' => [1, 10], 'shelves' => [1, 10], 'levels' => [1, 6]])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['aisles']]]);
        $this->postJson("/api/v1/inventory/stores/{$store}/locations/generate", ['prefix' => 'D', 'aisles' => [3, 1], 'shelves' => [1, 1]])->assertStatus(422);
        $this->assertSame(8, DB::table('storage_locations')->count());
        $this->assertTrue(AuditLog::query()->where('action', 'storage_locations.generated')->exists());
    }

    public function test_home_locations_one_primary_replace_and_bulk_assign(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $store = $this->mainStoreId($org);
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $rice = $this->stockedVariant($org, 'Miniket Rice');
        $this->actingAsUser($admin);
        $a = $this->location($store, 'A-01');
        $b = $this->location($store, 'B-01');
        $c = $this->location($store, 'C-01');
        $other = $this->createBranch($org, 'NORTH')->stores()->firstOrFail()->id;
        $foreignLocation = $this->location($other, 'X-01');

        // None marked: the first is primary.
        $saved = $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => [
            ['location_id' => $b['id']], ['location_id' => $a['id']],
        ]])->assertOk()->json('data');
        $this->assertSame(['B-01', 'A-01'], array_column(array_column($saved, 'location'), 'code'));
        $this->assertSame([true, false], array_column($saved, 'is_primary'));

        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => [
            ['location_id' => $a['id'], 'is_primary' => true], ['location_id' => $b['id'], 'is_primary' => true],
        ]])->assertStatus(422)->assertJsonPath('error.details.locations.0', 'Only one location can be the primary one.');
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $foreignLocation['id']]]])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['locations.0.location_id']]]);
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => [
            ['location_id' => $b['id']], ['location_id' => $a['id'], 'is_primary' => true],
        ]])->assertOk()->assertJsonPath('data.0.location.code', 'A-01')->assertJsonPath('data.0.is_primary', true);
        $this->assertSame(2, DB::table('variant_locations')->where('variant_id', $juice->id)->count());

        // The database refuses a second primary (inside a savepoint, so the test transaction survives).
        try {
            DB::transaction(fn () => DB::table('variant_locations')->insert(['id' => (string) Str::uuid7(), 'organization_id' => $org->id, 'store_id' => $store, 'variant_id' => $juice->id, 'location_id' => $c['id'], 'is_primary' => true, 'sort' => 9]));
            $this->fail('a second primary location was accepted');
        } catch (UniqueConstraintViolationException) {
            // expected
        }

        // Bulk: rice has none → primary; juice has a primary → overflow; again → skipped.
        $this->postJson('/api/v1/inventory/variant-locations/bulk', ['store_id' => $store, 'location_id' => $c['id'], 'variant_ids' => [$rice->id, $juice->id]])
            ->assertOk()->assertJsonPath('data', ['primary' => 1, 'overflow' => 1, 'skipped' => 0]);
        $this->postJson('/api/v1/inventory/variant-locations/bulk', ['store_id' => $store, 'location_id' => $c['id'], 'variant_ids' => [$rice->id, $juice->id]])
            ->assertOk()->assertJsonPath('data', ['primary' => 0, 'overflow' => 0, 'skipped' => 2]);
        $this->postJson('/api/v1/inventory/variant-locations/bulk', ['store_id' => $store, 'location_id' => $foreignLocation['id'], 'variant_ids' => [$rice->id]])->assertStatus(422);

        $rows = $this->getJson("/api/v1/inventory/variant-locations?store_id={$store}&variant_id={$juice->id}")->assertOk()->json('data');
        $this->assertSame(['A-01', 'B-01', 'C-01'], array_column(array_column($rows, 'location'), 'code'));
        $this->assertSame([true, false, false], array_column($rows, 'is_primary'));
        $this->getJson("/api/v1/inventory/variant-locations?location_id={$c['id']}")->assertJsonCount(2, 'data');
        $this->getJson("/api/v1/inventory/stores/{$store}/locations")->assertJsonPath('data.2.products_count', 2);

        // Empty set clears; a deactivated location cannot be newly assigned.
        $this->putJson("/api/v1/inventory/variants/{$rice->id}/locations", ['store_id' => $store, 'locations' => []])->assertOk()->assertJsonCount(0, 'data');
        $this->patchJson("/api/v1/inventory/stores/{$store}/locations/{$b['id']}", ['is_active' => false])->assertOk();
        $this->assertSame(['Location B-01 is inactive.'], $this->putJson("/api/v1/inventory/variants/{$rice->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $b['id']]]])
            ->assertStatus(422)->json('error.details')['locations.0.location_id']);
        $this->assertTrue(AuditLog::query()->where('action', 'variant_locations.saved')->exists());
        $this->assertTrue(AuditLog::query()->where('action', 'variant_locations.bulk_assigned')->exists());
    }

    public function test_stock_list_shows_the_primary_location_and_filters_by_location(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $store = $this->mainStoreId($org);
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $rice = $this->stockedVariant($org, 'Miniket Rice');
        $tea = $this->stockedVariant($org, 'Green Tea');
        $this->actingAsUser($admin);
        foreach ([$juice, $rice, $tea] as $v) {
            $this->adjust($store, 'opening', ['variant_id' => $v->id, 'quantity' => '5', 'unit_cost' => '2']);
        }
        $a = $this->location($store, 'A-01');
        $b = $this->location($store, 'B-01');
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $a['id']], ['location_id' => $b['id']]]])->assertOk();
        $this->putJson("/api/v1/inventory/variants/{$rice->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $b['id']]]])->assertOk();

        $this->assertSame('A-01', $this->stockRow($juice->id, $store)['location']);
        $this->assertSame($a['id'], $this->stockRow($juice->id, $store)['location_id']);
        $this->assertNull($this->stockRow($tea->id, $store)['location']);
        $this->getJson("/api/v1/inventory/stock?store_id={$store}")->assertJsonCount(3, 'data');

        $atB = collect($this->getJson("/api/v1/inventory/stock?location_id={$b['id']}")->assertOk()->json('data'))->pluck('variant.product_name')->sort()->values()->all();
        $this->assertSame(['Mango Juice', 'Miniket Rice'], $atB, 'primary or overflow');
        $this->getJson('/api/v1/inventory/stock?unassigned=1')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.variant.product_name', 'Green Tea');
    }

    public function test_shelf_labels_carry_the_location_of_the_chosen_store(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $store = $this->mainStoreId($org);
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $rice = $this->stockedVariant($org, 'Miniket Rice');
        $this->actingAsUser($admin);
        $a = $this->location($store, 'A-01-03');
        $this->postJson('/api/v1/inventory/variant-locations/bulk', ['store_id' => $store, 'location_id' => $a['id'], 'variant_ids' => [$juice->id]])->assertOk();

        $labels = collect($this->getJson("/api/v1/products/labels?variant_ids[]={$juice->id}&variant_ids[]={$rice->id}&store_id={$store}")->assertOk()->json('data.labels'))->keyBy('product_name');
        $this->assertSame('A-01-03', $labels['Mango Juice']['location']);
        $this->assertNull($labels['Miniket Rice']['location']);
        $this->assertNull($this->getJson("/api/v1/products/labels?variant_ids[]={$juice->id}")->json('data.labels.0.location'), 'no store chosen');

        // A store in a branch the user cannot access prints no location.
        $north = $this->createBranch($org, 'NORTH');
        $northClerk = $this->createUserWithRole($org, SystemRole::BranchManager, [$north->id]);
        $this->actingAsUser($northClerk)->getJson("/api/v1/products/labels?variant_ids[]={$juice->id}&store_id={$store}")->assertOk()->assertJsonPath('data.labels.0.location', null);
    }

    public function test_stocktake_by_location_counts_homed_variants_in_location_order(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $store = $this->mainStoreId($org);
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $rice = $this->stockedVariant($org, 'Miniket Rice');
        $tea = $this->stockedVariant($org, 'Green Tea');
        $soap = $this->stockedVariant($org, 'Apple Soap');
        $this->actingAsUser($admin);
        foreach ([$juice, $rice, $tea, $soap] as $v) {
            $this->adjust($store, 'opening', ['variant_id' => $v->id, 'quantity' => '5', 'unit_cost' => '2']);
        }
        $front = $this->location($store, 'Z-01', ['sort_order' => 1]);
        $back = $this->location($store, 'A-01', ['sort_order' => 2]);
        $unused = $this->location($store, 'Q-01', ['sort_order' => 3]);
        $this->putJson("/api/v1/inventory/variants/{$rice->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $back['id']]]])->assertOk();
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $front['id']]]])->assertOk();
        // Tea is overflow at the back.
        $this->putJson("/api/v1/inventory/variants/{$tea->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $unused['id']], ['location_id' => $back['id']]]])->assertOk();

        $other = $this->createBranch($org, 'NORTH')->stores()->firstOrFail()->id;
        $foreign = $this->location($other, 'X-01');
        $this->postJson('/api/v1/inventory/stocktakes', ['store_id' => $store, 'scope' => 'location', 'scope_ids' => [$foreign['id']]])
            ->assertStatus(422)->assertJsonPath('error.details.scope_ids.0', 'A selected location does not exist.');
        $this->postJson('/api/v1/inventory/stocktakes', ['store_id' => $store, 'scope' => 'location', 'scope_ids' => []])->assertStatus(422);

        $id = $this->postJson('/api/v1/inventory/stocktakes', ['store_id' => $store, 'scope' => 'location', 'scope_ids' => [$back['id'], $front['id']]])
            ->assertCreated()->json('data.id');
        $this->getJson("/api/v1/inventory/stocktakes/{$id}")->assertOk()
            ->assertJsonPath('data.scope', 'location')
            ->assertJsonPath('data.scope_items.0.name', 'A-01');
        $this->postJson("/api/v1/inventory/stocktakes/{$id}/start")->assertOk();
        $lines = $this->getJson("/api/v1/inventory/stocktakes/{$id}/lines")->assertOk()->json('data');
        // Z-01 (order 1) before A-01 (order 2); soap is not homed at either.
        $this->assertSame(['Mango Juice', 'Green Tea', 'Miniket Rice'], array_column(array_column($lines, 'variant'), 'product_name'));
        $this->assertSame(['Z-01', 'Q-01', 'A-01'], array_column($lines, 'location'), 'the primary location is shown');

        // Every other scope follows the store's walking order too: no location last.
        $this->postJson("/api/v1/inventory/stocktakes/{$id}/cancel")->assertOk();
        $all = $this->postJson('/api/v1/inventory/stocktakes', ['store_id' => $store, 'scope' => 'all'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/inventory/stocktakes/{$all}/start")->assertOk();
        $this->assertSame(['Mango Juice', 'Miniket Rice', 'Green Tea', 'Apple Soap'], array_column(array_column($this->getJson("/api/v1/inventory/stocktakes/{$all}/lines")->json('data'), 'variant'), 'product_name'));
    }

    public function test_transfer_put_away_list_in_location_order_with_pdf(): void
    {
        $pdf = $this->fakePdfRenderer();
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $north = $this->createBranch($org, 'NORTH');
        $from = $this->mainStoreId($org);
        $to = $north->stores()->firstOrFail()->id;
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $pills = $this->stockedVariant($org, 'Paracetamol', ['track_batches' => true]);
        $tea = $this->stockedVariant($org, 'Green Tea');
        $this->actingAsUser($admin);
        $this->adjust($from, 'opening', ['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '2']);
        $this->adjust($from, 'opening', ['variant_id' => $tea->id, 'quantity' => '10', 'unit_cost' => '2']);
        $this->adjust($from, 'opening', ['variant_id' => $pills->id, 'quantity' => '10', 'unit_cost' => '2', 'batch_number' => 'B-77', 'expires_on' => '2027-03-31']);
        $batch = $this->getJson("/api/v1/inventory/batches?variant_id={$pills->id}")->json('data.0.batch.id');
        $shelf = $this->location($to, 'B-02');
        $front = $this->location($to, 'A-09', ['sort_order' => 1]);
        $over = $this->location($to, 'C-01');
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $to, 'locations' => [['location_id' => $shelf['id']], ['location_id' => $over['id']]]])->assertOk();
        $this->putJson("/api/v1/inventory/variants/{$pills->id}/locations", ['store_id' => $to, 'locations' => [['location_id' => $front['id']]]])->assertOk();
        $transfer = $this->postJson('/api/v1/inventory/transfers', ['from_store_id' => $from, 'to_store_id' => $to, 'lines' => [
            ['variant_id' => $tea->id, 'quantity' => '1'],
            ['variant_id' => $juice->id, 'quantity' => '3'],
            ['variant_id' => $pills->id, 'quantity' => '4', 'batch_id' => $batch],
        ]])->assertCreated()->json('data');

        $data = $this->getJson("/api/v1/inventory/transfers/{$transfer['id']}/put-away")->assertOk()->json('data');
        $this->assertSame($to, $data['transfer']['store']['id']);
        $this->assertSame(['Paracetamol', 'Mango Juice', 'Green Tea'], array_column(array_column($data['lines'], 'variant'), 'product_name'));
        $this->assertSame(['A-09', 'B-02', null], array_map(fn ($l) => $l['location']['code'] ?? null, $data['lines']));
        $this->assertSame(['C-01'], $data['lines'][1]['overflow']);
        $this->assertSame('B-77', $data['lines'][0]['batch']['batch_number']);
        $this->assertSame('4.000', $data['lines'][0]['quantity']);

        $this->postJson("/api/v1/inventory/transfers/{$transfer['id']}/receive")->assertOk();
        $this->get("/api/v1/inventory/transfers/{$transfer['id']}/put-away?format=pdf")->assertOk()
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertHeader('Content-Disposition', 'inline; filename="'.$transfer['number'].'-put-away.pdf"');
        $html = $pdf->lastHtml();
        foreach (['Put-away list', $transfer['number'], 'A-09', 'B-02', 'C-01', 'No location', 'Paracetamol', 'B-77', '31 Mar 2027', 'Main Store'] as $text) {
            $this->assertStringContainsString($text, $html);
        }
        $this->assertLessThan(strpos($html, 'No location'), strpos($html, 'B-02'), 'unassigned last');

        // Isolation: another branch's manager and another organization see nothing.
        $south = $this->createBranch($org, 'SOUTH');
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$south->id]))
            ->getJson("/api/v1/inventory/transfers/{$transfer['id']}/put-away")->assertNotFound();
        ['admin' => $foreign] = $this->provisionTenant('Other Co');
        $this->actingAsUser($foreign)->getJson("/api/v1/inventory/transfers/{$transfer['id']}/put-away")->assertNotFound();
    }

    public function test_permissions_branch_scoping_and_tenant_isolation(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant('Acme');
        ['admin' => $rival, 'organization' => $rivalOrg] = $this->provisionTenant('Rival');
        $store = $this->mainStoreId($org);
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $rivalJuice = $this->stockedVariant($rivalOrg, 'Rival Juice');
        $this->actingAsUser($admin);
        $a = $this->location($store, 'A-01');
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => [['location_id' => $a['id']]]])->assertOk();

        $online = $this->createUserWithRole($org, SystemRole::OnlineStoreManager, [$branch->id]); // inventory.view only
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $this->actingAsUser($cashier)->getJson("/api/v1/inventory/stores/{$store}/locations")->assertForbidden();
        $this->actingAsUser($online)->getJson("/api/v1/inventory/stores/{$store}/locations")->assertOk()->assertJsonCount(1, 'data');
        $this->getJson("/api/v1/inventory/variant-locations?store_id={$store}")->assertOk()->assertJsonCount(1, 'data');
        $this->postJson("/api/v1/inventory/stores/{$store}/locations", ['code' => 'B-01'])->assertForbidden();
        $this->postJson("/api/v1/inventory/stores/{$store}/locations/generate", ['aisles' => [1, 1], 'shelves' => [1, 1]])->assertForbidden();
        $this->patchJson("/api/v1/inventory/stores/{$store}/locations/{$a['id']}", ['name' => 'x'])->assertForbidden();
        $this->deleteJson("/api/v1/inventory/stores/{$store}/locations/{$a['id']}")->assertForbidden();
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => []])->assertForbidden();
        $this->postJson('/api/v1/inventory/variant-locations/bulk', ['store_id' => $store, 'location_id' => $a['id'], 'variant_ids' => [$juice->id]])->assertForbidden();

        // Another branch.
        $north = $this->createBranch($org, 'NORTH');
        $northManager = $this->createUserWithRole($org, SystemRole::InventoryManager, [$north->id]);
        $this->actingAsUser($northManager)->getJson("/api/v1/inventory/stores/{$store}/locations")->assertNotFound();
        $this->getJson("/api/v1/inventory/variant-locations?variant_id={$juice->id}")->assertOk()->assertJsonCount(0, 'data');
        $this->postJson("/api/v1/inventory/stores/{$store}/locations", ['code' => 'B-01'])->assertNotFound();
        $this->patchJson("/api/v1/inventory/stores/{$store}/locations/{$a['id']}", ['name' => 'x'])->assertNotFound();
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $store, 'locations' => []])->assertStatus(422);

        // Another organization.
        $this->actingAsUser($rival);
        $this->getJson("/api/v1/inventory/stores/{$store}/locations")->assertNotFound();
        $this->getJson("/api/v1/inventory/variant-locations?location_id={$a['id']}")->assertOk()->assertJsonCount(0, 'data');
        $this->patchJson("/api/v1/inventory/stores/{$store}/locations/{$a['id']}", ['name' => 'x'])->assertNotFound();
        $this->deleteJson("/api/v1/inventory/stores/{$store}/locations/{$a['id']}")->assertNotFound();
        $this->postJson("/api/v1/inventory/stores/{$store}/locations/generate", ['aisles' => [1, 1], 'shelves' => [1, 1]])->assertNotFound();
        $rivalStore = $this->mainStoreId($rivalOrg);
        $this->putJson("/api/v1/inventory/variants/{$rivalJuice->id}/locations", ['store_id' => $rivalStore, 'locations' => [['location_id' => $a['id']]]])->assertStatus(422);
        $this->putJson("/api/v1/inventory/variants/{$juice->id}/locations", ['store_id' => $rivalStore, 'locations' => []])->assertStatus(422);
        $this->getJson("/api/v1/inventory/stock?location_id={$a['id']}")->assertOk()->assertJsonCount(0, 'data');
        $this->assertDatabaseHas('storage_locations', ['id' => $a['id'], 'name' => null]);
    }
}
