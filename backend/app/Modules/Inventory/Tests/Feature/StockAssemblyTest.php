<?php

namespace App\Modules\Inventory\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Branches\Infrastructure\Models\Branch;
use App\Modules\Branches\Infrastructure\Models\Store;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC9 §2: kit assemblies and break-downs — stock and cost, FEFO and kit batches, no negative
 * stock, the BOM snapshot, the preview, access and tenant isolation.
 */
class StockAssemblyTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    private Organization $org;

    private User $admin;

    private Branch $branch;

    private string $store;

    protected function setUp(): void
    {
        parent::setUp();
        ['admin' => $this->admin, 'organization' => $this->org, 'branch' => $this->branch] = $this->provisionTenant('Alpha');
        $this->store = $this->mainStoreId($this->org);
        $this->actingAsUser($this->admin);
    }

    /**
     * @param  list<array{0: ProductVariant, 1: string}>  $components
     */
    private function bom(ProductVariant $kit, array $components): void
    {
        $this->putJson("/api/v1/products/variants/{$kit->id}/components", [
            'components' => array_map(fn (array $c) => ['variant_id' => $c[0]->id, 'quantity' => $c[1]], $components),
        ])->assertOk();
    }

    private function assembly(ProductVariant $kit, string $quantity, string $kind = 'assemble', int $status = 201, ?string $store = null): TestResponse
    {
        return $this->postJson('/api/v1/inventory/assemblies', [
            'store_id' => $store ?? $this->store, 'kind' => $kind, 'kit_variant_id' => $kit->id, 'quantity' => $quantity, 'notes' => 'Eid rush',
        ])->assertStatus($status);
    }

    private function opening(ProductVariant $variant, string $quantity, string $cost, ?string $batch = null, ?string $expires = null): void
    {
        $this->adjust($this->store, 'opening', array_filter(['variant_id' => $variant->id, 'quantity' => $quantity, 'unit_cost' => $cost, 'batch_number' => $batch, 'expires_on' => $expires]));
    }

    private function onHand(ProductVariant $variant): string
    {
        return $this->stockRow($variant->id, $this->store)['quantity'] ?? '0.000';
    }

    /** Σ quantity × average cost of every stock row of the organization, unrounded. */
    private function inventoryValue(): string
    {
        return DB::table('stock_levels')->where('organization_id', $this->org->id)->get(['quantity', 'average_cost'])
            ->reduce(fn (string $sum, object $l) => Decimal::add($sum, Decimal::mul((string) $l->quantity, (string) $l->average_cost, 8), 8), '0');
    }

    public function test_assemble_moves_components_into_kits_at_exactly_the_consumed_value(): void
    {
        $kit = $this->stockedVariant($this->org, 'Eid Hamper');
        $dates = $this->stockedVariant($this->org, 'Dates');
        $box = $this->stockedVariant($this->org, 'Gift box');
        $this->opening($dates, '10', '4.00');
        $this->adjust($this->store, 'correction', ['variant_id' => $dates->id, 'quantity' => '5', 'unit_cost' => '5.00']); // average 65 / 15 = 4.3333
        $this->opening($box, '5', '2.50');
        $this->bom($kit, [[$dates, '2'], [$box, '1']]);
        $before = $this->inventoryValue();

        $assembly = $this->assembly($kit, '3')->json('data');

        $this->assertSame(['ASM-000001', 'assemble', '3.000', 'Eid rush'], [$assembly['number'], $assembly['kind'], $assembly['quantity'], $assembly['notes']]);
        $this->assertSame($kit->id, $assembly['kit_variant']['id']);
        $this->assertSame([['6.000', '4.3333', '26.00'], ['3.000', '2.5000', '7.50']], array_map(fn (array $l) => [$l['quantity'], $l['unit_cost'], $l['total_cost']], $assembly['lines']));
        $this->assertSame('33.50', $assembly['total_cost']);
        // 6 × 4.3333 + 3 × 2.5 = 33.4998 consumed; 33.4998 / 3 = 11.1666 per kit.
        $this->assertSame('11.1666', $assembly['kit_unit_cost']);
        $this->assertNull($assembly['kit_batch']);

        $this->assertSame(['9.000', '2.000', '3.000'], [$this->onHand($dates), $this->onHand($box), $this->onHand($kit)]);
        $this->assertSame('33.50', $this->stockRow($kit->id, $this->store)['value']);
        $this->assertSame(0, Decimal::compare($before, $this->inventoryValue()), 'inventory value does not drift');

        $moves = DB::table('stock_movements')->where('reference_type', 'stock_assembly')->where('reference_id', $assembly['id'])->orderBy('type')->get();
        $this->assertSame(['assembly_in', 'assembly_out', 'assembly_out'], $moves->pluck('type')->all());
        $this->assertSame(['ASM-000001'], $moves->pluck('reference_number')->unique()->values()->all());
        $this->getJson("/api/v1/inventory/movements?type=assembly_in&variant_id={$kit->id}")->assertOk()->assertJsonPath('data.0.reference.type', 'stock_assembly');

        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'inventory.assembly_posted')->where('subject_id', $assembly['id'])->firstOrFail();
        $this->assertSame(['ASM-000001', 'assemble', '33.50'], [$audit->new_values['number'], $audit->new_values['kind'], $audit->new_values['total_cost']]);

        $this->getJson("/api/v1/inventory/assemblies/{$assembly['id']}")->assertOk()
            ->assertJsonPath('data.lines.0.allocations.0.quantity', '6.000')
            ->assertJsonPath('data.kit_allocations.0.quantity', '3.000')
            ->assertJsonPath('data.kit_allocations.0.unit_cost', '11.1666');
    }

    public function test_fefo_skips_recalled_batches_and_a_batch_tracked_kit_gets_a_batch_with_the_earliest_expiry(): void
    {
        $kit = $this->stockedVariant($this->org, 'First aid kit', ['track_batches' => true]);
        $pills = $this->stockedVariant($this->org, 'Pills', ['track_batches' => true]);
        $bandage = $this->stockedVariant($this->org, 'Bandage');
        $soon = now()->addMonths(6)->toDateString();
        $year = now()->addYear()->toDateString();
        $this->opening($pills, '10', '9.00', 'B-0', $soon);
        $this->opening($pills, '3', '1.00', 'B-1', $year);
        $this->opening($pills, '5', '2.00', 'B-2', now()->addYears(2)->toDateString());
        $this->opening($bandage, '10', '1.00');
        DB::table('batches')->where('batch_number', 'B-0')->update(['recall_blocks_sales' => true, 'recalled_at' => now()]);
        $this->bom($kit, [[$pills, '2'], [$bandage, '1']]);

        $assembly = $this->assembly($kit, '3')->json('data');

        $pillLine = $assembly['lines'][0];
        $this->assertSame([['B-1', '3.000', '1.0000'], ['B-2', '3.000', '2.0000']], array_map(fn (array $a) => [$a['batch_number'], $a['quantity'], $a['unit_cost']], $pillLine['allocations']));
        $this->assertSame(['6.000', '9.00'], [$pillLine['quantity'], $pillLine['total_cost']]);
        $this->assertSame(['ASM-000001', $year], [$assembly['kit_batch']['batch_number'], $assembly['kit_batch']['expires_on']]);
        $this->assertSame('4.0000', $assembly['kit_unit_cost']); // (9 + 3) / 3
        $this->assertSame('3.000', (string) DB::table('stock_levels')->where('batch_id', $assembly['kit_batch']['id'])->value('quantity'));
        $this->assertSame('10.000', (string) DB::table('stock_levels as l')->join('batches as b', 'b.id', '=', 'l.batch_id')->where('b.batch_number', 'B-0')->value('l.quantity'));

        $b1 = (string) DB::table('batches')->where('batch_number', 'B-1')->value('id');
        $trace = $this->getJson("/api/v1/inventory/batches/{$b1}/trace")->assertOk()->json('data');
        $this->assertSame('-3.000', collect($trace['moves']['rows'])->firstWhere('type', 'assembly_out')['quantity']);
    }

    public function test_insufficient_stock_is_refused_with_every_short_component_even_where_negative_stock_is_allowed(): void
    {
        $this->branch->forceFill(['allow_negative_stock' => true])->save();
        $kit = $this->stockedVariant($this->org, 'Combo');
        $soap = $this->stockedVariant($this->org, 'Soap');
        $towel = $this->stockedVariant($this->org, 'Towel');
        $this->opening($soap, '1', '3.00');
        $this->bom($kit, [[$soap, '2'], [$towel, '1']]);

        $this->assembly($kit, '1', status: 422)->assertJsonPath('error.code', 'INSUFFICIENT_STOCK')
            ->assertJsonPath('error.details.short', [
                ['variant_id' => $soap->id, 'needed' => '2.000', 'available' => '1.000'],
                ['variant_id' => $towel->id, 'needed' => '1.000', 'available' => '0.000'],
            ]);
        $this->assembly($kit, '1', 'disassemble', 422)->assertJsonPath('error.details.short.0', ['variant_id' => $kit->id, 'needed' => '1.000', 'available' => '0.000']);

        // Nothing posted: no document, no movement, stock unchanged, no number used.
        $this->assertSame(0, DB::table('stock_assemblies')->count());
        $this->assertSame(0, DB::table('stock_movements')->where('reference_type', 'stock_assembly')->count());
        $this->assertSame('1.000', $this->onHand($soap));
        $this->opening($soap, '1', '3.00');
        $this->opening($towel, '1', '1.00');
        $this->assembly($kit, '1')->assertJsonPath('data.number', 'ASM-000001');
        $this->assertSame(['0.000', '0.000', '1.000'], [$this->onHand($soap), $this->onHand($towel), $this->onHand($kit)]);
    }

    public function test_the_lines_keep_the_bill_of_materials_used_when_it_changes_later(): void
    {
        $kit = $this->stockedVariant($this->org, 'Tea set');
        $tea = $this->stockedVariant($this->org, 'Tea');
        $cup = $this->stockedVariant($this->org, 'Cup');
        $this->opening($tea, '20', '2.00');
        $this->opening($cup, '20', '1.00');
        $this->bom($kit, [[$tea, '1'], [$cup, '2']]);
        $first = $this->assembly($kit, '2')->json('data');

        $this->bom($kit, [[$tea, '3']]);
        $second = $this->assembly($kit, '1')->json('data');

        $old = $this->getJson("/api/v1/inventory/assemblies/{$first['id']}")->assertOk()->json('data.lines');
        $this->assertSame([[$tea->id, '2.000'], [$cup->id, '4.000']], array_map(fn (array $l) => [$l['component_variant']['id'], $l['quantity']], $old));
        $this->assertSame([[$tea->id, '3.000']], array_map(fn (array $l) => [$l['component_variant']['id'], $l['quantity']], $second['lines']));
    }

    public function test_disassemble_splits_the_kit_value_by_bom_weight_and_balances_exactly(): void
    {
        $kit = $this->stockedVariant($this->org, 'Snack box');
        [$a, $b, $c] = [$this->stockedVariant($this->org, 'Chips'), $this->stockedVariant($this->org, 'Nuts'), $this->stockedVariant($this->org, 'Juice')];
        foreach ([$a, $b, $c] as $component) {
            $this->opening($component, '1', '1.00');
        }
        $this->opening($kit, '2', '10.00');
        $this->bom($kit, [[$a, '1'], [$b, '1'], [$c, '1']]);
        $before = $this->inventoryValue();

        $broken = $this->assembly($kit, '1', 'disassemble')->json('data');

        $this->assertSame(['disassemble', '10.00', '10.0000'], [$broken['kind'], $broken['total_cost'], $broken['kit_unit_cost']]);
        // Equal weights: 3.33 + 3.33 + 3.34 (the rounding on the last line).
        $this->assertSame([['3.3300', '3.33'], ['3.3300', '3.33'], ['3.3400', '3.34']], array_map(fn (array $l) => [$l['unit_cost'], $l['total_cost']], $broken['lines']));
        $this->assertSame(['1.000', '2.000', '2.000', '2.000'], [$this->onHand($kit), $this->onHand($a), $this->onHand($b), $this->onHand($c)]);
        $this->assertSame(0, Decimal::compare($before, $this->inventoryValue()), 'inventory value does not drift');

        // A kit with a batch-tracked component cannot be broken down.
        $pills = $this->stockedVariant($this->org, 'Pills', ['track_batches' => true]);
        $pack = $this->stockedVariant($this->org, 'Pill pack');
        $this->opening($pack, '1', '5.00');
        $this->bom($pack, [[$pills, '10']]);
        $this->assembly($pack, '1', 'disassemble', 422)->assertJsonPath('error.code', 'DISASSEMBLY_BATCH_TRACKED');

        // Not more kits than on hand.
        $this->assembly($kit, '2', 'disassemble', 422)->assertJsonPath('error.code', 'INSUFFICIENT_STOCK')
            ->assertJsonPath('error.details.short.0', ['variant_id' => $kit->id, 'needed' => '2.000', 'available' => '1.000']);
        $this->assertSame(1, DB::table('stock_assemblies')->count());
    }

    public function test_preview_shows_needs_shortfalls_max_buildable_and_costs_only_with_view_cost(): void
    {
        $kit = $this->stockedVariant($this->org, 'Combo');
        $soap = $this->stockedVariant($this->org, 'Soap');
        $towel = $this->stockedVariant($this->org, 'Towel');
        $this->opening($soap, '7', '3.00');
        $this->opening($towel, '2', '5.00');
        $this->bom($kit, [[$soap, '2'], [$towel, '1']]);

        $preview = $this->getJson("/api/v1/inventory/assemblies/preview?store_id={$this->store}&kit_variant_id={$kit->id}&quantity=3&kind=assemble")->assertOk()->json('data');
        $this->assertSame('2.000', $preview['max_buildable']); // min(floor(7 / 2), floor(2 / 1))
        $this->assertSame([['6.000', '7.000', '0.000', '18.00'], ['3.000', '2.000', '1.000', '15.00']], array_map(fn (array $r) => [$r['needed'], $r['on_hand'], $r['short'], $r['estimated_cost']], $preview['components']));
        $this->assertSame(['11.0000', '33.00', false], [$preview['estimated_kit_unit_cost'], $preview['estimated_total_cost'], $preview['can_post']]);

        $this->assembly($kit, '2');
        $breakDown = $this->getJson("/api/v1/inventory/assemblies/preview?store_id={$this->store}&kit_variant_id={$kit->id}&quantity=1&kind=disassemble")->assertOk()->json('data');
        $this->assertSame(['2.000', '1.000', '0.000', true], [$breakDown['max_buildable'], $breakDown['kit']['needed'], $breakDown['kit']['short'], $breakDown['can_post']]);
        $this->assertSame(['6.00', '5.00'], array_column($breakDown['components'], 'estimated_cost'));

        $this->actingAsUser($this->roleUser(['inventory.view'], $this->branch->id));
        $hidden = $this->getJson("/api/v1/inventory/assemblies/preview?store_id={$this->store}&kit_variant_id={$kit->id}&quantity=1")->assertOk()->json('data');
        $this->assertNull($hidden['estimated_kit_unit_cost']);
        $this->assertSame([null, null], array_column($hidden['components'], 'estimated_cost'));
        $list = $this->getJson('/api/v1/inventory/assemblies')->assertOk()->json('data');
        $this->assertNull($list[0]['total_cost']);
        $this->getJson("/api/v1/inventory/assemblies/{$list[0]['id']}")->assertOk()->assertJsonPath('data.lines.0.unit_cost', null)->assertJsonPath('data.lines.0.allocations.0.unit_cost', null);
    }

    public function test_permissions_filters_store_access_and_tenant_isolation(): void
    {
        $kit = $this->stockedVariant($this->org, 'Combo');
        $soap = $this->stockedVariant($this->org, 'Soap');
        $this->opening($soap, '10', '3.00');
        $this->bom($kit, [[$soap, '2']]);
        $assembly = $this->assembly($kit, '1')->json('data');
        $this->assembly($kit, '1', 'disassemble');
        $this->assembly($soap, '1', status: 422)->assertJsonPath('error.code', 'KIT_NO_COMPONENTS');

        $this->assertCount(1, $this->getJson('/api/v1/inventory/assemblies?kind=disassemble')->assertOk()->json('data'));
        $this->assertCount(2, $this->getJson("/api/v1/inventory/assemblies?variant_id={$soap->id}")->assertOk()->json('data'));
        $this->assertCount(1, $this->getJson('/api/v1/inventory/assemblies?search=000001')->assertOk()->json('data'));

        // inventory.view reads, posting needs inventory.assemble (the Inventory Manager has it).
        $this->actingAsUser($this->roleUser(['inventory.view'], $this->branch->id));
        $this->assembly($kit, '1', status: 403);
        $this->actingAsUser($this->createUserWithRole($this->org, SystemRole::InventoryManager, [$this->branch->id]));
        $this->assembly($kit, '1');

        // A user of another branch neither sees nor posts in this store.
        $north = $this->createBranch($this->org, 'NORTH');
        $northStore = $this->inTenant($this->org, fn () => Store::query()->where('branch_id', $north->id)->firstOrFail()->id);
        $this->actingAsUser($this->roleUser(['inventory.view', 'inventory.assemble'], $north->id));
        $this->assembly($kit, '1', status: 422)->assertJsonValidationErrors('store_id', 'error.details');
        $this->assertSame([], $this->getJson('/api/v1/inventory/assemblies')->assertOk()->json('data'));
        $this->getJson("/api/v1/inventory/assemblies/{$assembly['id']}")->assertNotFound();
        $this->assembly($kit, '1', status: 422, store: $northStore)->assertJsonPath('error.code', 'INSUFFICIENT_STOCK');

        // Another organization.
        ['admin' => $otherAdmin] = $this->provisionTenant('Beta');
        $this->actingAsUser($otherAdmin);
        $this->getJson("/api/v1/inventory/assemblies/{$assembly['id']}")->assertNotFound();
        $this->assertSame([], $this->getJson('/api/v1/inventory/assemblies')->assertOk()->json('data'));
        $this->getJson("/api/v1/inventory/assemblies/preview?store_id={$this->store}&kit_variant_id={$kit->id}")->assertStatus(422);
        $this->assembly($kit, '1', status: 422);
    }

    /**
     * @param  list<string>  $permissions
     */
    private function roleUser(array $permissions, string $branchId): User
    {
        $role = $this->inTenant($this->org, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Custom '.implode(',', $permissions)]);
            $role->permissions()->sync($permissions);

            return $role;
        });

        return $this->createUserWithRole($this->org, $role, [$branchId]);
    }
}
