<?php

namespace App\Modules\Products\Tests\Feature;

use App\Modules\Catalog\Tests\Concerns\CreatesCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** "Archive selected" on the products list: all chosen products archived together, or none. */
class ProductBulkArchiveTest extends TestCase
{
    use CreatesCatalog, InteractsWithTenancy, RefreshDatabase;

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
            'variants' => [['purchase_price' => '18.50', 'selling_price' => '25.00', 'barcodes' => [$barcode]]],
        ])->assertCreated()->json('data.id');
    }

    public function test_archives_the_chosen_products_together_and_audits_each(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $a = $this->createProduct($catalog, 'Tea', '4006381333931');
        $b = $this->createProduct($catalog, 'Coffee', '4006381333948');
        $kept = $this->createProduct($catalog, 'Sugar', '4006381333955');

        $this->postJson('/api/v1/products/bulk-archive', ['product_ids' => [$a, $b]])->assertOk()->assertJsonPath('data.archived', 2);

        $this->assertSame(2, DB::table('products')->whereIn('id', [$a, $b])->whereNotNull('deleted_at')->count());
        $this->assertNull(DB::table('products')->where('id', $kept)->value('deleted_at'));
        $this->assertSame(2, DB::table('audit_logs')->where('action', 'product.archived')->count());
        $this->getJson('/api/v1/products?archived=1')->assertOk()->assertJsonCount(2, 'data');
    }

    public function test_refuses_all_when_one_is_archived_already_or_from_another_organization(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $a = $this->createProduct($catalog, 'Tea', '4006381333931');
        $b = $this->createProduct($catalog, 'Coffee', '4006381333948');
        $this->deleteJson("/api/v1/products/{$b}")->assertNoContent();

        $this->postJson('/api/v1/products/bulk-archive', ['product_ids' => [$a, $b]])->assertUnprocessable()->assertJsonValidationErrors('product_ids', 'error.details');
        $this->assertNull(DB::table('products')->where('id', $a)->value('deleted_at'));

        ['admin' => $other, 'organization' => $otherOrg] = $this->provisionTenant('Other Shop');
        $otherCatalog = $this->createCatalog($otherOrg);
        $this->actingAsUser($other);
        $theirs = $this->createProduct($otherCatalog, 'Rice', '4006381333962');
        $this->postJson('/api/v1/products/bulk-archive', ['product_ids' => [$theirs, $a]])->assertUnprocessable();
        $this->assertNull(DB::table('products')->where('id', $a)->value('deleted_at'));
        $this->assertNull(DB::table('products')->where('id', $theirs)->value('deleted_at'));
    }

    public function test_needs_products_manage(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $a = $this->createProduct($catalog, 'Tea', '4006381333931');

        $clerk = $this->createUserWithRole($org, SystemRole::Cashier);
        $this->actingAsUser($clerk)->postJson('/api/v1/products/bulk-archive', ['product_ids' => [$a]])->assertForbidden();
        $this->assertNull(DB::table('products')->where('id', $a)->value('deleted_at'));
    }
}
