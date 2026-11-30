<?php

namespace App\Modules\Products\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC9 §1: a kit variant's bill of materials — validation, replace / clear, costs, the product
 * read flags, permissions and tenant isolation.
 */
class KitComponentsTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    private Organization $org;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        ['admin' => $this->admin, 'organization' => $this->org] = $this->provisionTenant('Alpha');
        $this->actingAsUser($this->admin);
    }

    /**
     * @param  list<array{0: ProductVariant|string, 1: string}>  $components
     */
    private function save(ProductVariant $kit, array $components, int $status = 200): TestResponse
    {
        return $this->putJson("/api/v1/products/variants/{$kit->id}/components", [
            'components' => array_map(fn (array $c) => ['variant_id' => $c[0] instanceof ProductVariant ? $c[0]->id : $c[0], 'quantity' => $c[1]], $components),
        ])->assertStatus($status);
    }

    /** @return array<string, mixed> the variant as the product page shows it */
    private function variantRead(ProductVariant $variant): array
    {
        return $this->getJson("/api/v1/products/{$variant->product_id}")->assertOk()->json('data.variants.0');
    }

    public function test_replace_and_clear_the_bill_of_materials_with_cost_estimate_flags_and_audit(): void
    {
        $kit = $this->stockedVariant($this->org, 'Eid Hamper');
        $dates = $this->stockedVariant($this->org, 'Dates 500g');
        $box = $this->stockedVariant($this->org, 'Gift box');
        $store = $this->mainStoreId($this->org);
        $this->adjust($store, 'opening', ['variant_id' => $dates->id, 'quantity' => '10', 'unit_cost' => '4.00']);
        $this->adjust($store, 'opening', ['variant_id' => $box->id, 'quantity' => '5', 'unit_cost' => '2.50']);

        $saved = $this->save($kit, [[$dates, '2'], [$box, '1']])->json('data');
        $this->assertSame($kit->id, $saved['kit_variant_id']);
        $this->assertSame([$dates->id, $box->id], array_column($saved['components'], 'component_variant_id'));
        $this->assertSame(['Dates 500g', '2.000', 'pcs', '4.0000'], [$saved['components'][0]['product_name'], $saved['components'][0]['quantity'], $saved['components'][0]['unit'], $saved['components'][0]['average_cost']]);
        $this->assertSame('10.50', $saved['kit_cost_estimate']);
        $this->assertSame($saved, $this->getJson("/api/v1/products/variants/{$kit->id}/components")->assertOk()->json('data'));
        // The chosen store's average (same stock here).
        $this->assertSame('10.50', $this->getJson("/api/v1/products/variants/{$kit->id}/components?store_id={$store}")->assertOk()->json('data.kit_cost_estimate'));

        $this->assertTrue($this->variantRead($kit)['is_kit']);
        $this->assertSame(0, $this->variantRead($kit)['used_in_kits_count']);
        $this->assertFalse($this->variantRead($dates)['is_kit']);
        $this->assertSame(1, $this->variantRead($dates)['used_in_kits_count']);
        $listed = collect($this->getJson('/api/v1/products?search=Eid')->assertOk()->json('data'))->first();
        $this->assertTrue($listed['variants'][0]['is_kit']);

        // Replace: the whole set.
        $this->save($kit, [[$box, '3']])->assertJsonCount(1, 'data.components')->assertJsonPath('data.kit_cost_estimate', '7.50');
        $this->assertSame(0, $this->variantRead($dates)['used_in_kits_count']);
        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'products.kit_components_updated')->latest('created_at')->latest('id')->firstOrFail();
        $this->assertEquals([['variant_id' => $box->id, 'quantity' => '3.000']], $audit->new_values['components']);
        $this->assertCount(2, $audit->old_values['components']);

        // Clear: an empty list removes the bill of materials.
        $this->save($kit, [])->assertJsonPath('data.components', [])->assertJsonPath('data.kit_cost_estimate', null);
        $this->assertFalse($this->variantRead($kit)['is_kit']);
        $this->assertSame(3, AuditLog::query()->withoutGlobalScopes()->where('action', 'products.kit_components_updated')->count());
    }

    public function test_validation_of_products_nesting_self_and_duplicates(): void
    {
        $kit = $this->stockedVariant($this->org, 'Combo pack');
        $soap = $this->stockedVariant($this->org, 'Soap');
        $service = $this->stockedVariant($this->org, 'Gift wrapping', ['type' => 'service', 'track_stock' => false]);
        $untracked = $this->stockedVariant($this->org, 'Loose ribbon', ['track_stock' => false]);
        $phone = $this->stockedVariant($this->org, 'Phone', ['track_serials' => true]);
        $rice = $this->stockedVariant($this->org, 'Rice', decimalUnit: true);

        foreach ([$service, $untracked, $phone] as $invalid) {
            $this->save($kit, [[$invalid, '1']], 422)->assertJsonPath('error.code', 'KIT_INVALID_PRODUCT')->assertJsonPath('error.details.variant_id', $invalid->id);
            $this->save($invalid, [[$soap, '1']], 422)->assertJsonPath('error.code', 'KIT_INVALID_PRODUCT');
        }
        $this->save($kit, [[(string) Str::uuid(), '1']], 422)->assertJsonPath('error.code', 'KIT_INVALID_PRODUCT');
        $this->save($kit, [[$kit, '1']], 422)->assertJsonPath('error.code', 'KIT_NESTED');
        $this->save($kit, [[$soap, '1'], [$soap, '2']], 422)->assertJsonValidationErrors('components.1.variant_id', 'error.details');
        $this->save($kit, [[$soap, '0']], 422)->assertJsonValidationErrors('components.0.quantity', 'error.details');
        $this->save($kit, [[$soap, '1.5']], 422)->assertJsonValidationErrors('components.0.quantity', 'error.details');
        $this->save($kit, array_fill(0, 51, [$soap, '1']), 422)->assertJsonValidationErrors('components', 'error.details');
        $this->putJson("/api/v1/products/variants/{$kit->id}/components", [])->assertStatus(422)->assertJsonValidationErrors('components', 'error.details');

        // Decimal units may use fractions (break-bulk: 0.5 kg of rice per pack).
        $this->save($kit, [[$soap, '2'], [$rice, '0.5']]);

        // No nesting, either way.
        $hamper = $this->stockedVariant($this->org, 'Hamper');
        $this->save($hamper, [[$kit, '1']], 422)->assertJsonPath('error.code', 'KIT_NESTED');
        $this->save($soap, [[$rice, '1']], 422)->assertJsonPath('error.code', 'KIT_NESTED');
        $this->assertFalse($this->variantRead($hamper)['is_kit']);
    }

    public function test_costs_hidden_without_view_cost_and_permissions(): void
    {
        $kit = $this->stockedVariant($this->org, 'Gift pack');
        $tea = $this->stockedVariant($this->org, 'Tea');
        $this->adjust($this->mainStoreId($this->org), 'opening', ['variant_id' => $tea->id, 'quantity' => '4', 'unit_cost' => '3.00']);
        $this->save($kit, [[$tea, '2']]);

        $viewer = $this->roleUser(['products.view']);
        $this->actingAsUser($viewer);
        $data = $this->getJson("/api/v1/products/variants/{$kit->id}/components")->assertOk()->json('data');
        $this->assertNull($data['components'][0]['average_cost']);
        $this->assertNull($data['kit_cost_estimate']);
        $this->assertSame('2.000', $data['components'][0]['quantity']);
        $this->putJson("/api/v1/products/variants/{$kit->id}/components", ['components' => []])->assertForbidden();

        $this->actingAsUser($this->roleUser(['inventory.view']));
        $this->getJson("/api/v1/products/variants/{$kit->id}/components")->assertForbidden();
    }

    public function test_tenant_isolation(): void
    {
        $kit = $this->stockedVariant($this->org, 'Gift pack');
        $tea = $this->stockedVariant($this->org, 'Tea');
        $this->save($kit, [[$tea, '1']]);

        ['admin' => $otherAdmin, 'organization' => $other] = $this->provisionTenant('Beta');
        $theirs = $this->stockedVariant($other, 'Their kit');
        $this->save($kit, [[$this->stockedVariant($other, 'Their tea'), '1']], 422)->assertJsonPath('error.code', 'KIT_INVALID_PRODUCT');

        $this->actingAsUser($otherAdmin);
        $this->getJson("/api/v1/products/variants/{$kit->id}/components")->assertNotFound();
        $this->putJson("/api/v1/products/variants/{$kit->id}/components", ['components' => []])->assertNotFound();
        $this->putJson("/api/v1/products/variants/{$theirs->id}/components", ['components' => [['variant_id' => $tea->id, 'quantity' => '1']]])
            ->assertStatus(422)->assertJsonPath('error.code', 'KIT_INVALID_PRODUCT');
        $this->assertSame(1, $this->inTenant($this->org, fn () => $kit->components()->count()));
    }

    /**
     * @param  list<string>  $permissions
     */
    private function roleUser(array $permissions): User
    {
        $role = $this->inTenant($this->org, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Custom '.implode(',', $permissions)]);
            $role->permissions()->sync($permissions);

            return $role;
        });

        return $this->createUserWithRole($this->org, $role);
    }
}
