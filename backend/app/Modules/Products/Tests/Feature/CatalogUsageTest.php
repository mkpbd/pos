<?php

namespace App\Modules\Products\Tests\Feature;

use App\Modules\Catalog\Infrastructure\Models\Category;
use App\Modules\Catalog\Tests\Concerns\CreatesCatalog;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\Role;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The Catalog page shows how many products use each category, brand, unit, tax rate and
 * attribute, archived ones apart, so a delete that would be refused is explained up front.
 */
class CatalogUsageTest extends TestCase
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
            'brand_id' => $catalog['brand']->id,
            'unit_id' => $catalog['unit']->id,
            'tax_rate_id' => $catalog['tax']->id,
            'track_stock' => true,
            'is_active' => true,
            'variants' => [['purchase_price' => '18.50', 'selling_price' => '25.00', 'barcodes' => [$barcode]]],
        ])->assertCreated()->json('data.id');
    }

    public function test_counts_products_per_record_with_archived_apart(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $juice = $this->createProduct($catalog, 'Mango Juice', '4006381333931');
        $soap = $this->createProduct($catalog, 'Old Soap', '4006381333948');
        $this->deleteJson("/api/v1/products/{$soap}")->assertNoContent();

        // Juice is also filed under Snacks; it has a "size" option, as the Size attribute is named.
        $snacks = app(TenantContext::class)->runAs($org->id, fn () => Category::query()->create(['name' => 'Snacks']));
        DB::table('product_extra_categories')->insert(['id' => (string) str()->uuid(), 'organization_id' => $org->id, 'product_id' => $juice, 'category_id' => $snacks->id]);
        DB::table('products')->where('id', $juice)->update(['options' => json_encode([['name' => 'size', 'values' => ['1 L']]])]);
        $size = $this->postJson('/api/v1/attributes', ['name' => 'Size', 'display' => 'button', 'is_filterable' => true, 'values' => [['value' => '1 L']]])->assertCreated()->json('data.id');
        $colour = $this->postJson('/api/v1/attributes', ['name' => 'Colour', 'display' => 'button', 'is_filterable' => true, 'values' => [['value' => 'Red']]])->assertCreated()->json('data.id');

        $usage = $this->getJson('/api/v1/products/catalog-usage')->assertOk()->json('data');

        $both = ['products' => 1, 'archived' => 1];
        $this->assertSame($both, $usage['categories'][$catalog['category']->id]);
        $this->assertSame(['products' => 1, 'archived' => 0], $usage['categories'][$snacks->id]);
        $this->assertSame($both, $usage['brands'][$catalog['brand']->id]);
        $this->assertSame($both, $usage['units'][$catalog['unit']->id]);
        $this->assertSame($both, $usage['tax_rates'][$catalog['tax']->id]);
        $this->assertSame(['products' => 1, 'archived' => 0], $usage['attributes'][$size]);
        $this->assertArrayNotHasKey($colour, $usage['attributes']);
    }

    public function test_stays_in_the_organization_and_needs_products_view(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $catalog = $this->createCatalog($org);
        $this->actingAsUser($admin);
        $this->createProduct($catalog, 'Tea', '4006381333962');

        ['admin' => $other] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($other)->getJson('/api/v1/products/catalog-usage')->assertOk()
            ->assertJsonPath('data.categories', [])->assertJsonPath('data.brands', []);

        $nobody = $this->createUserWithRole($org, app(TenantContext::class)->runAs($org->id, function () {
            $role = Role::query()->create(['name' => 'Storefront only']);
            $role->permissions()->sync(['storefront.view']);

            return $role;
        }));
        $this->actingAsUser($nobody)->getJson('/api/v1/products/catalog-usage')->assertForbidden();
    }
}
