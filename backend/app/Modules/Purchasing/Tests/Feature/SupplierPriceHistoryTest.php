<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * SC8 §3: supplier price history — written by posted receipts (accepted lines, net of the line
 * discount, before the bill discount; on inspection for two-step receipts), supplier quotes and
 * catalog cost changes; the backfill; the stats read and the catalog's 90-day change.
 */
class SupplierPriceHistoryTest extends TestCase
{
    use BuildsProcurement, ReadsExports, RefreshDatabase;

    private function today(Organization $org): string
    {
        return $this->inTenant($org, fn () => app(OrganizationDate::class)->today());
    }

    /**
     * @return list<array{supplier_id: string, variant_id: string, unit_cost: string, source_type: string, source_id: string, recorded_on: string}>
     */
    private function history(?string $sourceType = null): array
    {
        return DB::table('supplier_price_history')
            ->when($sourceType, fn ($q, string $t) => $q->where('source_type', $t))
            ->orderBy('created_at')->orderBy('unit_cost')
            ->get(['supplier_id', 'variant_id', 'unit_cost', 'source_type', 'source_id', 'recorded_on'])
            ->map(fn (object $r) => (array) $r)->all();
    }

    /**
     * @param  list<array<string, mixed>>  $lines
     * @param  array<string, mixed>  $extra
     */
    private function receive(Organization $org, string $supplierId, string $store, array $lines, array $extra = []): array
    {
        return $this->postJson('/api/v1/purchasing/receipts', $extra + [
            'supplier_id' => $supplierId, 'store_id' => $store, 'invoice_date' => $this->today($org), 'lines' => $lines,
        ])->assertCreated()->json('data');
    }

    private function point(Organization $org, string $supplierId, string $variantId, string $cost, int $daysAgo): void
    {
        DB::table('supplier_price_history')->insert([
            'id' => (string) Str::uuid(), 'organization_id' => $org->id, 'supplier_id' => $supplierId, 'variant_id' => $variantId,
            'unit_cost' => $cost, 'source_type' => 'goods_receipt', 'source_id' => (string) Str::uuid(),
            'recorded_on' => CarbonImmutable::parse($this->today($org))->subDays($daysAgo)->toDateString(), 'created_at' => now(),
        ]);
    }

    /**
     * @param  list<string>  $permissions
     */
    private function customUser(Organization $org, array $permissions, string $branchId): User
    {
        $role = $this->inTenant($org, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Custom '.implode(',', $permissions)]);
            $role->permissions()->sync($permissions);

            return $role;
        });

        return $this->createUserWithRole($org, $role, [$branchId]);
    }

    public function test_receipts_write_net_prices_of_accepted_lines(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $water = $this->stockedVariant($org, 'Water');
        $rice = $this->stockedVariant($org, 'Rice');
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);

        $receipt = $this->receive($org, $pran->id, $store, [
            // 20 less 10 % = 18 (the bonus units and the bill discount are not part of the price).
            ['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '20', 'discount_percent' => '10', 'bonus_quantity' => '2'],
            ['variant_id' => $water->id, 'quantity' => '5', 'unit_cost' => '9.5'],
            // Rejected in full: no price point.
            ['variant_id' => $rice->id, 'quantity' => '4', 'unit_cost' => '50', 'rejected_quantity' => '4', 'rejection_reason' => 'damaged'],
        ], ['bill_discount' => ['type' => 'amount', 'value' => '10']]);

        $points = $this->history('goods_receipt');
        $this->assertSame([
            [$pran->id, $juice->id, '18.0000', $receipt['id'], $this->today($org)],
            [$pran->id, $water->id, '9.5000', $receipt['id'], $this->today($org)],
        ], array_map(fn (array $p) => [$p['supplier_id'], $p['variant_id'], $p['unit_cost'], $p['source_id'], $p['recorded_on']], collect($points)->sortBy('unit_cost', SORT_NUMERIC, true)->values()->all()));
    }

    public function test_two_step_receipts_write_when_inspected(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $this->patchJson('/api/v1/purchasing/approval-settings', ['inspection_required' => true])->assertOk();

        $receipt = $this->receive($org, $pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '20']]);
        $this->assertSame('awaiting_inspection', $receipt['status']);
        $this->assertSame([], $this->history());

        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", ['lines' => [
            ['line_id' => $receipt['lines'][0]['id'], 'rejected_quantity' => '4', 'rejection_reason' => 'damaged'],
        ]])->assertOk()->assertJsonPath('data.status', 'posted');
        $this->assertSame([['20.0000', 'goods_receipt', $receipt['id']]], array_map(fn (array $p) => [$p['unit_cost'], $p['source_type'], $p['source_id']], $this->history()));
        // Inspecting again adds nothing.
        $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/inspect", ['lines' => []])->assertOk();
        $this->assertCount(1, $this->history());
    }

    public function test_quotes_write_their_prices_and_a_new_answer_replaces_them(): void
    {
        $this->fakePdfRenderer();
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $water = $this->stockedVariant($org, 'Water');
        $pran = $this->supplier($org, 'Pran');
        $mills = $this->supplier($org, 'Mills');
        $this->actingAsUser($admin);
        $rfq = $this->postJson('/api/v1/purchasing/rfqs', [
            'store_id' => $store, 'title' => 'Eid restock', 'reply_by' => now()->addDays(3)->toDateString(), 'supplier_ids' => [$pran->id, $mills->id],
            'lines' => [['variant_id' => $juice->id, 'quantity' => '100'], ['variant_id' => $water->id, 'quantity' => '50']],
        ])->assertCreated()->json('data');
        [$juiceLine, $waterLine] = array_column($rfq['lines'], 'id');
        $this->transition("rfqs/{$rfq['id']}/send")->assertOk();

        $quote = fn (array $body) => $this->transition("rfqs/{$rfq['id']}/quotes", $body)->assertOk();
        $quote(['supplier_id' => $pran->id, 'status' => 'received', 'lines' => [
            ['rfq_line_id' => $juiceLine, 'unit_price' => '18.5'], ['rfq_line_id' => $waterLine, 'unit_price' => '9'],
        ]]);
        $this->assertEqualsCanonicalizing([[$juice->id, '18.5000'], [$water->id, '9.0000']], array_map(fn (array $p) => [$p['variant_id'], $p['unit_cost']], $this->history('supplier_quote')));
        $this->assertSame($this->today($org), $this->history()[0]['recorded_on']);

        $quote(['supplier_id' => $pran->id, 'status' => 'received', 'lines' => [['rfq_line_id' => $juiceLine, 'unit_price' => '18']]]);
        $this->assertSame([[$pran->id, $juice->id, '18.0000']], array_map(fn (array $p) => [$p['supplier_id'], $p['variant_id'], $p['unit_cost']], $this->history('supplier_quote')));

        $quote(['supplier_id' => $mills->id, 'status' => 'received', 'lines' => [['rfq_line_id' => $juiceLine, 'unit_price' => '17.25']]]);
        $quote(['supplier_id' => $mills->id, 'status' => 'declined']);
        $this->assertSame([$pran->id], array_column($this->history('supplier_quote'), 'supplier_id'));
    }

    public function test_catalog_cost_changes_write_once_per_change(): void
    {
        ['admin' => $admin, 'org' => $org, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);

        $row = $this->catalogRow($pran->id, $juice->id, ['unit_cost' => '10.5'])->json('data');
        $this->patchJson("/api/v1/purchasing/supplier-products/{$row['id']}", ['unit_cost' => '10.50'])->assertOk();
        $this->patchJson("/api/v1/purchasing/supplier-products/{$row['id']}", ['lead_time_days' => 3])->assertOk();
        $this->assertSame([['10.5000', 'catalog', $row['id']]], array_map(fn (array $p) => [$p['unit_cost'], $p['source_type'], $p['source_id']], $this->history()));

        $this->patchJson("/api/v1/purchasing/supplier-products/{$row['id']}", ['unit_cost' => '11'])->assertOk();
        $this->assertSame(['10.5000', '11.0000'], array_column($this->history('catalog'), 'unit_cost'));
    }

    public function test_the_backfill_rebuilds_receipt_and_quote_points_idempotently(): void
    {
        $this->fakePdfRenderer();
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $mills = $this->supplier($org, 'Mills');
        $this->actingAsUser($admin);
        $this->receive($org, $pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '20', 'discount_percent' => '12.5']]);
        $rfq = $this->postJson('/api/v1/purchasing/rfqs', [
            'store_id' => $store, 'title' => 'x', 'reply_by' => now()->addDays(3)->toDateString(), 'supplier_ids' => [$pran->id, $mills->id],
            'lines' => [['variant_id' => $juice->id, 'quantity' => '10']],
        ])->assertCreated()->json('data');
        $this->transition("rfqs/{$rfq['id']}/send")->assertOk();
        $this->transition("rfqs/{$rfq['id']}/quotes", ['supplier_id' => $mills->id, 'status' => 'received', 'lines' => [['rfq_line_id' => $rfq['lines'][0]['id'], 'unit_price' => '16.8']]])->assertOk();

        $written = $this->history();
        $this->assertEqualsCanonicalizing(['17.5000', '16.8000'], array_column($written, 'unit_cost'));
        DB::table('supplier_price_history')->delete();

        $migration = require base_path('app/Modules/Purchasing/Infrastructure/Database/Migrations/2026_12_29_100520_create_supplier_price_history.php');
        $migration::backfill('UTC');
        $migration::backfill('UTC');
        $this->assertEqualsCanonicalizing($written, $this->history());
    }

    public function test_the_stats_read_the_catalog_change_and_permissions(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $mills = $this->supplier($org, 'Mills');
        $gone = $this->supplier($org, 'Gone', ['is_active' => false]);
        $this->actingAsUser($admin);
        $this->catalogRow($pran->id, $juice->id, ['unit_cost' => '11']); // a catalog point today: 11
        $this->point($org, $pran->id, $juice->id, '10', 100);
        $this->point($org, $pran->id, $juice->id, '12', 30);
        $this->point($org, $mills->id, $juice->id, '10.5', 5);
        $this->point($org, $gone->id, $juice->id, '5', 1);

        $data = $this->getJson("/api/v1/purchasing/price-history?variant_id={$juice->id}")->assertOk()->json('data');
        $this->assertSame(['10.0000', '12.0000', '10.5000', '5.0000', '11.0000'], array_column($data['points'], 'unit_cost'));
        $stats = collect($data['suppliers'])->keyBy('supplier.name');
        $this->assertSame(
            ['points' => 3, 'last' => '11.0000', 'min' => '10.0000', 'max' => '12.0000', 'average' => '11.0000', 'change_90d_percent' => '10.00'],
            array_intersect_key($stats['Pran'], array_flip(['points', 'last', 'min', 'max', 'average', 'change_90d_percent'])),
        );
        $this->assertNull($stats['Mills']['change_90d_percent']); // nothing 90 days old
        // The inactive supplier's 5.00 does not count as the cheapest current price.
        $this->assertSame(['Mills', '10.5000'], [$data['cheapest_supplier']['supplier']['name'], $data['cheapest_supplier']['unit_cost']]);

        // Range and supplier filters (the 90-day change ignores the range).
        $from = CarbonImmutable::parse($this->today($org))->subDays(40)->toDateString();
        $ranged = $this->getJson("/api/v1/purchasing/price-history?variant_id={$juice->id}&supplier_id={$pran->id}&from={$from}")->assertOk()->json('data');
        $this->assertSame(['12.0000', '11.0000'], array_column($ranged['points'], 'unit_cost'));
        $this->assertSame(['11.0000', '11.5000', '10.00'], [$ranged['suppliers'][0]['min'], $ranged['suppliers'][0]['average'], $ranged['suppliers'][0]['change_90d_percent']]);
        $this->getJson('/api/v1/purchasing/price-history')->assertStatus(422);
        $this->getJson("/api/v1/purchasing/price-history?variant_id={$juice->id}&from=2026-02-01&to=2026-01-01")->assertStatus(422);

        // The catalog shows the 90-day change.
        $this->getJson("/api/v1/purchasing/supplier-products?variant_id={$juice->id}")->assertOk()->assertJsonPath('data.0.price_change_90d_percent', '10.00');

        // Without products.view_cost: no history, no change on the catalog.
        $viewer = $this->customUser($org, ['purchases.view'], $branch->id);
        $this->actingAsUser($viewer);
        $this->getJson("/api/v1/purchasing/price-history?variant_id={$juice->id}")->assertForbidden();
        $this->getJson("/api/v1/purchasing/supplier-products?variant_id={$juice->id}")->assertOk()->assertJsonPath('data.0.price_change_90d_percent', null);
        $this->actingAsUser($this->customUser($org, ['products.view_cost'], $branch->id));
        $this->getJson("/api/v1/purchasing/price-history?variant_id={$juice->id}")->assertForbidden();

        // Another organization sees nothing of it.
        ['admin' => $otherAdmin] = $this->procurementWorld('Other Retail');
        $this->actingAsUser($otherAdmin);
        $this->getJson("/api/v1/purchasing/price-history?variant_id={$juice->id}")->assertOk()
            ->assertJsonCount(0, 'data.points')->assertJsonCount(0, 'data.suppliers')->assertJsonPath('data.cheapest_supplier', null);
    }
}
