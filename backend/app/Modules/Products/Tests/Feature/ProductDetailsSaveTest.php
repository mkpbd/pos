<?php

namespace App\Modules\Products\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Catalog\Infrastructure\Models\Unit;
use App\Modules\Catalog\Tests\Concerns\CreatesCatalog;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Audit PC-01: saving a product's details without `variants` keeps the stored variants, so a
 * page opened before a price change elsewhere cannot put the old prices back.
 * Audit PC-02: users without products.view_cost may not set cost prices anywhere.
 */
class ProductDetailsSaveTest extends TestCase
{
    use CreatesCatalog, InteractsWithTenancy, RefreshDatabase;

    private User $admin;

    private Organization $org;

    /** @var array<string, mixed> */
    private array $catalog;

    protected function setUp(): void
    {
        parent::setUp();
        ['admin' => $this->admin, 'organization' => $this->org] = $this->provisionTenant();
        $this->catalog = $this->createCatalog($this->org);
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function details(array $overrides = []): array
    {
        return array_replace([
            'name' => 'Mango Juice 250ml',
            'type' => 'standard',
            'category_id' => $this->catalog['category']->id,
            'unit_id' => $this->catalog['unit']->id,
            'track_stock' => true,
            'is_active' => true,
        ], $overrides);
    }

    private function createProduct(): string
    {
        return $this->actingAsUser($this->admin)->postJson('/api/v1/products', $this->details([
            'variants' => [[
                'purchase_price' => '18.50',
                'selling_price' => '25.00',
                'barcodes' => ['4006381333931', ['barcode' => '4006381333948', 'units' => '12', 'pack_name' => 'Carton', 'price' => '288.00']],
                'price_tiers' => [['min_quantity' => '6', 'price' => '24.00']],
            ]],
        ]))->assertCreated()->json('data.id');
    }

    public function test_details_save_without_variants_keeps_a_price_changed_elsewhere(): void
    {
        $id = $this->createProduct();
        $variantId = $this->getJson("/api/v1/products/{$id}")->json('data.variants.0.id');

        // Another user changes the price in the variant grid after the editor was opened.
        $this->putJson("/api/v1/products/{$id}/variants", [
            'options' => null,
            'variants' => [['id' => $variantId, 'purchase_price' => '19.00', 'selling_price' => '30.00', 'barcodes' => ['4006381333931', '4006381333948']]],
        ])->assertOk();

        // The editor saves a new name only: no variants in the payload.
        $this->putJson("/api/v1/products/{$id}", $this->details(['name' => 'Mango Juice 300ml']))
            ->assertOk()
            ->assertJsonPath('data.name', 'Mango Juice 300ml')
            ->assertJsonPath('data.variants.0.id', $variantId)
            ->assertJsonPath('data.variants.0.selling_price', '30.00')
            ->assertJsonPath('data.variants.0.purchase_price', '19.00')
            ->assertJsonPath('data.variants.0.price_tiers.0.price', '24.00');

        $carton = $this->getJson("/api/v1/products/{$id}")->json('data.variants.0.packs');
        $this->assertCount(1, $carton);
        $this->assertSame('288.00', $carton[0]['price']);

        // Two updates: the grid's price change, then the name only (no variant entries).
        $updates = AuditLog::query()->where('subject_id', $id)->where('action', 'product.updated')->pluck('new_values');
        $this->assertCount(2, $updates);
        $this->assertContains(['name' => 'Mango Juice 300ml'], $updates->all());
    }

    public function test_options_cannot_be_sent_without_variants(): void
    {
        $id = $this->createProduct();

        $this->putJson("/api/v1/products/{$id}", $this->details(['options' => [['name' => 'Size', 'values' => ['S']]]]))
            ->assertUnprocessable()
            ->assertJsonValidationErrors('options', 'error.details');
    }

    public function test_a_new_product_still_needs_variants(): void
    {
        $this->actingAsUser($this->admin)->postJson('/api/v1/products', $this->details())
            ->assertUnprocessable()
            ->assertJsonValidationErrors('variants', 'error.details');
    }

    public function test_details_save_still_checks_packs_against_a_new_whole_unit(): void
    {
        $kg = $this->inTenant($this->org, fn () => Unit::query()->create(['name' => 'Kilogram', 'code' => 'kg', 'allow_decimal' => true]));
        $id = $this->actingAsUser($this->admin)->postJson('/api/v1/products', $this->details([
            'unit_id' => $kg->id,
            'variants' => [['purchase_price' => '10', 'selling_price' => '12', 'barcodes' => [['barcode' => '4006381333955', 'units' => '2.5', 'pack_name' => 'Bag']]]],
        ]))->assertCreated()->json('data.id');

        // Pieces are whole: the stored 2.5 kg bag no longer fits.
        $this->putJson("/api/v1/products/{$id}", $this->details())
            ->assertUnprocessable()
            ->assertJsonValidationErrors('variants.0.barcodes.0.units', 'error.details');
    }

    public function test_users_without_view_cost_keep_costs_and_may_not_set_them(): void
    {
        $id = $this->createProduct();
        $variantId = $this->getJson("/api/v1/products/{$id}")->json('data.variants.0.id');
        $clerk = $this->roleUser(['products.view', 'products.manage']);
        $this->actingAsUser($clerk);

        $variant = ['id' => $variantId, 'selling_price' => '26.00', 'barcodes' => ['4006381333931']];

        $this->putJson("/api/v1/products/{$id}", $this->details(['variants' => [$variant + ['purchase_price' => '0']]]))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['variants.0.purchase_price' => 'You may not change cost prices.'], 'error.details');
        $this->putJson("/api/v1/products/{$id}/variants", ['options' => null, 'variants' => [$variant + ['purchase_price' => '0']]])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('variants.0.purchase_price', 'error.details');
        $this->postJson('/api/v1/products/bulk', ['product_ids' => [$id], 'changes' => ['price' => ['field' => 'purchase_price', 'mode' => 'set', 'value' => '1.00']]])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('changes.price.field', 'error.details');

        // Without a cost the stored one is kept; a new product starts at 0.00.
        $this->putJson("/api/v1/products/{$id}", $this->details(['variants' => [$variant]]))
            ->assertOk()
            ->assertJsonPath('data.variants.0.selling_price', '26.00')
            ->assertJsonMissingPath('data.variants.0.purchase_price');
        $newId = $this->postJson('/api/v1/products', $this->details(['name' => 'Orange Juice', 'variants' => [['selling_price' => '20.00']]]))
            ->assertCreated()->json('data.id');
        $this->postJson('/api/v1/products/bulk', ['product_ids' => [$id], 'changes' => ['price' => ['field' => 'selling_price', 'mode' => 'set', 'value' => '27.00']]])
            ->assertOk();

        $this->inTenant($this->org, function () use ($variantId, $newId) {
            $this->assertSame('18.50', ProductVariant::query()->findOrFail($variantId)->purchase_price);
            $this->assertSame('27.00', ProductVariant::query()->findOrFail($variantId)->selling_price);
            $this->assertSame('0.00', ProductVariant::query()->where('product_id', $newId)->firstOrFail()->purchase_price);
        });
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
