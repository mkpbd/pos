<?php

namespace App\Modules\Products\Tests\Feature;

use App\Modules\Catalog\Tests\Concerns\CreatesCatalog;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * PD1: a product is archived (soft delete, restorable) or, when it was never used, deleted for
 * good (hard delete). A product with history is refused and nothing changes.
 */
class ProductPermanentDeleteTest extends TestCase
{
    use CreatesCatalog, InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    /**
     * @param  array<string, mixed>  $catalog
     */
    private function createProduct(array $catalog, string $name, string $barcode): string
    {
        return $this->postJson('/api/v1/products', [
            'name' => $name,
            'type' => 'standard',
            'category_id' => $catalog['category']->id,
            'unit_id' => $catalog['unit']->id,
            'track_stock' => true,
            'is_active' => true,
            'variants' => [['purchase_price' => '18.50', 'selling_price' => '25.00', 'reorder_level' => '5', 'barcodes' => [$barcode]]],
        ])->assertCreated()->json('data.id');
    }

    public function test_an_unused_product_is_deleted_for_good_with_its_own_rows(): void
    {
        Storage::fake('public');
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $id = $this->createProduct($catalog, 'Mango Juice', '4006381333931');
        $variantId = (string) DB::table('product_variants')->where('product_id', $id)->value('id');
        $this->post("/api/v1/products/{$id}/images", ['image' => UploadedFile::fake()->image('mango.jpg')], ['Accept' => 'application/json'])->assertSuccessful();
        $path = (string) DB::table('product_images')->where('product_id', $id)->value('path');
        Storage::disk('public')->assertExists($path);
        // An empty stock level and a reorder rule are set-up, not history.
        $store = $this->mainStoreId($org);
        DB::table('stock_levels')->insert(['id' => (string) str()->uuid(), 'organization_id' => $org->id, 'branch_id' => DB::table('stores')->where('id', $store)->value('branch_id'), 'store_id' => $store, 'variant_id' => $variantId, 'quantity' => 0]);

        $this->deleteJson("/api/v1/products/{$id}/permanent")->assertNoContent();

        $this->assertSame(0, DB::table('products')->where('id', $id)->count());
        $this->assertSame(0, DB::table('product_variants')->where('id', $variantId)->count());
        $this->assertSame(0, DB::table('product_barcodes')->where('variant_id', $variantId)->count());
        $this->assertSame(0, DB::table('stock_levels')->where('variant_id', $variantId)->count());
        $this->assertSame(0, DB::table('product_images')->where('product_id', $id)->count());
        Storage::disk('public')->assertMissing($path);
        $this->assertSame(1, DB::table('audit_logs')->where('action', 'product.deleted')->where('subject_id', $id)->count());
        $this->getJson("/api/v1/products/{$id}")->assertNotFound();
        // The barcode is free again.
        $this->createProduct($catalog, 'Mango Juice again', '4006381333931');
    }

    public function test_an_archived_unused_product_can_be_deleted_for_good(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $id = $this->createProduct($catalog, 'Old Soap', '4006381333948');
        $this->deleteJson("/api/v1/products/{$id}")->assertNoContent();
        $this->getJson('/api/v1/products?archived=1')->assertOk()->assertJsonPath('data.0.id', $id);

        $this->deleteJson("/api/v1/products/{$id}/permanent")->assertNoContent();
        $this->assertSame(0, DB::table('products')->where('id', $id)->count());
        $this->postJson("/api/v1/products/{$id}/restore")->assertNotFound();
    }

    public function test_a_product_with_history_is_refused_and_left_as_it_was(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $id = $this->createProduct($catalog, 'Rice 5kg', '4006381333955');
        $variantId = (string) DB::table('product_variants')->where('product_id', $id)->value('id');
        $store = $this->mainStoreId($org);
        $this->adjust($store, 'opening', ['variant_id' => $variantId, 'quantity' => '10', 'unit_cost' => '10.00']);
        // Taken out again: the level is empty, the movements stay.
        $this->adjust($store, 'damage', ['variant_id' => $variantId, 'quantity' => '-10']);

        // Asked first: not deletable, because of its stock records; nothing changes.
        $this->getJson("/api/v1/products/{$id}/permanent")->assertOk()
            ->assertJsonPath('data.deletable', false)->assertJsonPath('data.reason', 'stock');
        $this->deleteJson("/api/v1/products/{$id}/permanent")->assertStatus(409)
            ->assertJsonPath('error.code', 'PRODUCT_HAS_HISTORY')->assertJsonPath('error.details.reason', 'stock');

        $this->assertSame(1, DB::table('products')->where('id', $id)->count());
        $this->assertSame(1, DB::table('product_variants')->where('id', $variantId)->count());
        $this->assertSame(1, DB::table('product_barcodes')->where('variant_id', $variantId)->count());
        $this->assertSame(1, DB::table('stock_levels')->where('variant_id', $variantId)->count());
        $this->assertSame(0, DB::table('audit_logs')->where('action', 'product.deleted')->count());
        // Archiving still works.
        $this->deleteJson("/api/v1/products/{$id}")->assertNoContent();
    }

    public function test_asking_first_says_an_unused_product_can_go_and_changes_nothing(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $id = $this->createProduct($catalog, 'Green Tea', '4006381333979');
        $variantId = (string) DB::table('product_variants')->where('product_id', $id)->value('id');

        $this->getJson("/api/v1/products/{$id}/permanent")->assertOk()
            ->assertJsonPath('data.deletable', true)->assertJsonPath('data.reason', null);

        // The check deleted nothing: the product, its variant and barcode are all still there.
        $this->assertSame(1, DB::table('products')->where('id', $id)->count());
        $this->assertSame(1, DB::table('product_variants')->where('id', $variantId)->count());
        $this->assertSame(1, DB::table('product_barcodes')->where('variant_id', $variantId)->count());
        $this->assertSame(0, DB::table('audit_logs')->where('action', 'product.deleted')->count());
        $this->getJson("/api/v1/products/{$id}")->assertOk();
    }

    public function test_needs_products_manage_and_stays_in_the_organization(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $id = $this->createProduct($catalog, 'Tea', '4006381333962');

        ['admin' => $other] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($other)->deleteJson("/api/v1/products/{$id}/permanent")->assertNotFound();
        $this->actingAsUser($other)->getJson("/api/v1/products/{$id}/permanent")->assertNotFound();

        $clerk = $this->createUserWithRole($org, SystemRole::Cashier);
        $this->actingAsUser($clerk)->deleteJson("/api/v1/products/{$id}/permanent")->assertForbidden();
        $this->actingAsUser($clerk)->getJson("/api/v1/products/{$id}/permanent")->assertForbidden();
        $this->assertSame(1, DB::table('products')->where('id', $id)->count());
    }
}
