<?php

namespace App\Modules\Products\Tests\Feature;

use App\Modules\Catalog\Tests\Concerns\CreatesCatalog;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * SC10: a selling price per pack (carton) charged at the till, and editing many products at once.
 */
class BulkEditsAndPackPricesTest extends TestCase
{
    use CreatesCatalog, InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    /**
     * @param  array<string, mixed>  $catalog
     * @param  array<string, mixed>  $variant
     * @return array<string, mixed>
     */
    private function payload(array $catalog, string $name, array $variant = []): array
    {
        return [
            'name' => $name,
            'type' => 'standard',
            'unit_id' => $catalog['unit']->id,
            'variants' => [$variant + [
                'purchase_price' => '18.50',
                'selling_price' => '25.00',
                'barcodes' => ['UNIT-'.$name, ['barcode' => 'CTN-'.$name, 'units' => '24', 'pack_name' => 'Carton', 'price' => '570.00']],
            ]],
        ];
    }

    public function test_a_pack_price_is_saved_checked_and_charged_from_one_full_pack_on(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);

        // 500 / 24 = 20.8333…: refused with the nearest price that works.
        $this->postJson('/api/v1/products', $this->payload($catalog, 'Juice', ['barcodes' => ['U1', ['barcode' => 'C1', 'units' => '24', 'pack_name' => 'Carton', 'price' => '500']]]))
            ->assertStatus(422)->assertJsonValidationErrors(['variants.0.barcodes.1.price'], 'error.details')
            ->assertJsonFragment(['variants.0.barcodes.1.price' => ['A pack price must come to a whole price per unit: 500.00 ÷ 24.000 is not. Try 499.92.']]);

        $product = $this->postJson('/api/v1/products', $this->payload($catalog, 'Juice'))->assertCreated()
            ->assertJsonPath('data.variants.0.packs.0.price', '570.00')
            ->assertJsonPath('data.variants.0.packs.0.units', '24.000')
            ->json('data');
        $variantId = $product['variants'][0]['id'];
        $variant = $this->inTenant($org, fn () => ProductVariant::query()->findOrFail($variantId));
        $store = $this->mainStoreId($org);
        $this->stockUp($store, $variant, '100', '18.50');

        $this->getJson("/api/v1/pos/lookup?store_id={$store}&code=CTN-Juice")->assertOk()
            ->assertJsonPath('data.scan_units', '24.000')->assertJsonPath('data.packs.0.price', '570.00');

        // 23 units: the unit price. 24 (one carton): 570 / 24 = 23.75 each. 50: still the carton price.
        $this->postJson('/api/v1/pos/price', $this->cart($store, [[$variant, '23']]))->assertOk()
            ->assertJsonPath('data.lines.0.unit_price', '25.00')->assertJsonPath('data.lines.0.price_source', 'catalog');
        $this->postJson('/api/v1/pos/price', $this->cart($store, [[$variant, '24']]))->assertOk()
            ->assertJsonPath('data.lines.0.unit_price', '23.75')->assertJsonPath('data.lines.0.price_source', 'pack')
            ->assertJsonPath('data.lines.0.line_total', '570.00');
        $this->postJson('/api/v1/pos/price', $this->cart($store, [[$variant, '50']]))->assertOk()
            ->assertJsonPath('data.lines.0.unit_price', '23.75')->assertJsonPath('data.lines.0.price_source', 'pack');

        $sale = $this->checkout($this->cart($store, [[$variant, '24']], [['cash', '570']]))->assertCreated()
            ->assertJsonPath('data.total', '570.00')->assertJsonPath('data.lines.0.price_source', 'pack')->json('data');
        $this->assertDatabaseHas('sale_lines', ['sale_id' => $sale['id'], 'price_source' => 'pack', 'unit_price' => '23.75']);

        // A lower quantity break still wins; clearing the pack price goes back to the unit price.
        $this->putJson("/api/v1/products/{$product['id']}", $this->payload($catalog, 'Juice', [
            'id' => $variantId, 'sku' => $product['variants'][0]['sku'],
            'price_tiers' => [['min_quantity' => '12', 'price' => '23.00']],
        ]))->assertOk();
        $this->postJson('/api/v1/pos/price', $this->cart($store, [[$variant, '24']]))->assertOk()
            ->assertJsonPath('data.lines.0.unit_price', '23.00')->assertJsonPath('data.lines.0.price_source', 'tier');
        $this->putJson("/api/v1/products/{$product['id']}", $this->payload($catalog, 'Juice', [
            'id' => $variantId, 'sku' => $product['variants'][0]['sku'], 'price_tiers' => [],
            'barcodes' => ['UNIT-Juice', ['barcode' => 'CTN-Juice', 'units' => '24', 'pack_name' => 'Carton', 'price' => '']],
        ]))->assertOk()->assertJsonPath('data.variants.0.packs.0.price', null);
        $this->postJson('/api/v1/pos/price', $this->cart($store, [[$variant, '24']]))->assertOk()
            ->assertJsonPath('data.lines.0.unit_price', '25.00')->assertJsonPath('data.lines.0.price_source', 'catalog');
    }

    public function test_many_products_change_together_in_one_transaction(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        ['admin' => $adminB, 'organization' => $orgB] = $this->provisionTenant('Other Shop');
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $ids = [];
        foreach (['Juice', 'Rice', 'Soap'] as $name) {
            $ids[] = $this->postJson('/api/v1/products', $this->payload($catalog, $name, ['selling_price' => '25.00', 'wholesale_price' => $name === 'Soap' ? null : '22.00']))->assertCreated()->json('data.id');
        }
        $foreign = $this->actingAsUser($adminB)->postJson('/api/v1/products', $this->payload($this->createCatalog($orgB), 'Theirs'))->assertCreated()->json('data.id');
        $this->actingAsUser($admin);

        $this->postJson('/api/v1/products/bulk', ['product_ids' => $ids, 'changes' => []])->assertStatus(422)
            ->assertJsonValidationErrors(['changes'], 'error.details');
        $this->postJson('/api/v1/products/bulk', ['product_ids' => [...$ids, $foreign], 'changes' => ['is_active' => false]])->assertStatus(422)
            ->assertJsonValidationErrors(['product_ids'], 'error.details');
        $this->postJson('/api/v1/products/bulk', ['product_ids' => $ids, 'changes' => ['category_id' => $foreign]])->assertStatus(422)
            ->assertJsonValidationErrors(['changes.category_id'], 'error.details');
        // A price move that would reach zero refuses the whole run, nothing is written.
        $this->postJson('/api/v1/products/bulk', ['product_ids' => $ids, 'changes' => ['price' => ['field' => 'selling_price', 'mode' => 'amount', 'value' => '-25']]])->assertStatus(422)
            ->assertJsonValidationErrors(['changes.price.value'], 'error.details');
        $this->assertDatabaseHas('product_variants', ['product_id' => $ids[0], 'selling_price' => '25.00']);

        // Category, tax rate, max discount and +10 % on the selling price rounded to the taka: 25 → 27.50 → 28.00.
        $this->postJson('/api/v1/products/bulk', ['product_ids' => $ids, 'changes' => [
            'category_id' => $catalog['category']->id,
            'tax_rate_id' => $catalog['tax']->id,
            'max_discount_percent' => '5',
            'reorder_level' => '12',
            'price' => ['field' => 'selling_price', 'mode' => 'percent', 'value' => '10', 'round' => '1.00'],
        ]])->assertOk()->assertJsonPath('data.products', 3)->assertJsonPath('data.variants', 3);
        foreach ($ids as $id) {
            $this->getJson("/api/v1/products/{$id}")->assertOk()
                ->assertJsonPath('data.category.id', $catalog['category']->id)
                ->assertJsonPath('data.tax_rate.id', $catalog['tax']->id)
                ->assertJsonPath('data.max_discount_percent', '5.00')
                ->assertJsonPath('data.variants.0.selling_price', '28.00')
                ->assertJsonPath('data.variants.0.reorder_level', '12.000');
        }
        $this->assertDatabaseHas('audit_logs', ['action' => 'product.bulk_updated', 'subject_id' => $ids[1]]);

        // Wholesale −2.00 only where a wholesale price exists; "set" fixes the purchase price everywhere; null clears the category.
        $this->postJson('/api/v1/products/bulk', ['product_ids' => $ids, 'changes' => [
            'category_id' => null,
            'price' => ['field' => 'wholesale_price', 'mode' => 'amount', 'value' => '-2'],
        ]])->assertOk()->assertJsonPath('data.variants', 2);
        $this->getJson("/api/v1/products/{$ids[0]}")->assertOk()->assertJsonPath('data.variants.0.wholesale_price', '20.00')->assertJsonPath('data.category', null);
        $this->getJson("/api/v1/products/{$ids[2]}")->assertOk()->assertJsonPath('data.variants.0.wholesale_price', null);
        $this->postJson('/api/v1/products/bulk', ['product_ids' => [$ids[2]], 'changes' => ['price' => ['field' => 'purchase_price', 'mode' => 'set', 'value' => '19.90', 'round' => '0.50']]])->assertOk();
        $this->getJson("/api/v1/products/{$ids[2]}")->assertOk()->assertJsonPath('data.variants.0.purchase_price', '20.00');

        // The other shop's products are untouched and its admin cannot reach ours.
        $this->actingAsUser($adminB)->postJson('/api/v1/products/bulk', ['product_ids' => $ids, 'changes' => ['is_active' => false]])->assertStatus(422);
        $this->assertDatabaseHas('product_variants', ['product_id' => $foreign, 'selling_price' => '25.00']);
    }
}
