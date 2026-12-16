<?php

namespace App\Modules\Products\Tests\Feature;

use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Products\Infrastructure\Models\Product;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * UX2: stock on the product list — on request, and the low / out of stock filter.
 */
class ProductListStockTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    /** @var array<string, mixed> */
    private array $tenant;

    private string $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenant = $this->provisionTenant();
        $this->store = $this->mainStoreId($this->tenant['organization']);
        $this->actingAsUser($this->admin());
    }

    private function admin(): User
    {
        return $this->tenant['admin'];
    }

    private function stocked(string $name, string $quantity, string $reorderLevel = '0'): ProductVariant
    {
        $variant = $this->stockedVariant($this->tenant['organization'], $name, [], $reorderLevel);
        if ($quantity !== '0') {
            $this->adjust($this->store, 'opening', ['variant_id' => $variant->id, 'quantity' => $quantity, 'unit_cost' => '1.00'])->assertCreated();
        }

        return $variant;
    }

    /**
     * @return list<string>
     */
    private function names(string $query): array
    {
        return array_column($this->getJson("/api/v1/products?{$query}")->assertOk()->json('data'), 'name');
    }

    public function test_the_list_has_stock_only_when_asked(): void
    {
        $this->stocked('Juice', '7');
        $tea = $this->stocked('Tea', '0');
        $this->inTenant($this->tenant['organization'], fn () => Product::query()->whereKey($tea->product_id)->update(['track_stock' => false]));

        $this->assertArrayNotHasKey('stock', $this->getJson('/api/v1/products')->assertOk()->json('data.0.variants.0'));
        $this->getJson('/api/v1/products?with_stock=1')->assertOk()
            ->assertJsonPath('data.0.variants.0.stock.total', '7.000')
            ->assertJsonPath('data.0.variants.0.stock.by_store.0.store_id', $this->store)
            ->assertJsonMissingPath('data.0.variants.0.back_in_stock_open')
            // Not stock-tracked.
            ->assertJsonPath('data.1.variants.0.stock', null);
    }

    public function test_filters_low_and_out_of_stock_products(): void
    {
        $this->stocked('At the level', '5', '5');
        $this->stocked('Above the level', '6', '5');
        $this->stocked('No level', '1');
        $this->stocked('Never stocked', '0');
        $this->stocked('Never stocked with level', '0', '2');
        $untracked = $this->stocked('Untracked', '0', '2');
        $this->inTenant($this->tenant['organization'], fn () => Product::query()->whereKey($untracked->product_id)->update(['track_stock' => false]));

        $this->assertSame(['At the level', 'Never stocked with level'], $this->names('stock=low'));
        $this->assertSame(['Never stocked', 'Never stocked with level'], $this->names('stock=out'));
        $this->assertSame(['Never stocked'], $this->names('stock=out&search=stocked&sort=name&per_page=1'));
        $this->getJson('/api/v1/products?stock=plenty')->assertUnprocessable()->assertJsonValidationErrors('stock', 'error.details');
    }

    public function test_a_product_with_one_stocked_variant_is_not_out_but_can_be_low(): void
    {
        $red = $this->stocked('Shirt', '9', '2');
        $this->inTenant($this->tenant['organization'], fn () => ProductVariant::query()->create([
            'product_id' => $red->product_id, 'sku' => 'SHIRT-BLUE', 'name' => 'Blue', 'option_values' => ['Colour' => 'Blue'],
            'purchase_price' => '1.00', 'selling_price' => '2.00', 'reorder_level' => '2',
        ]));

        $this->assertSame(['Shirt'], $this->names('stock=low'));
        $this->assertSame([], $this->names('stock=out'));
    }

    public function test_stock_needs_inventory_view_and_counts_only_the_users_branches(): void
    {
        $organization = $this->tenant['organization'];
        $this->stocked('Juice', '7', '2');
        $other = $this->createBranch($organization, 'CTG');

        // Another branch's manager sees none of the main branch's stock.
        $this->actingAsUser($this->createUserWithRole($organization, SystemRole::BranchManager, [$other->id]));
        $this->getJson('/api/v1/products?with_stock=1')->assertOk()->assertJsonPath('data.0.variants.0.stock.total', '0.000');
        $this->assertSame(['Juice'], $this->names('stock=low'));
        $this->assertSame(['Juice'], $this->names('stock=out'));

        $this->actingAsUser($this->createUserWithRole($organization, SystemRole::BranchManager, [$this->tenant['branch']->id]));
        $this->assertSame([], $this->names('stock=out'));

        // Without inventory.view the list shows no stock and cannot be filtered by it.
        $this->actingAsUser($this->createUserWithRole($organization, SystemRole::Cashier, [$this->tenant['branch']->id]));
        $this->getJson('/api/v1/products?with_stock=1')->assertOk()->assertJsonPath('data.0.variants.0.stock', null);
        $this->getJson('/api/v1/products?stock=out')->assertForbidden();
    }

    public function test_stock_of_another_organization_is_never_counted(): void
    {
        $this->stocked('Juice', '7', '2');

        $other = $this->provisionTenant('Other Shop');
        $this->actingAsUser($other['admin']);
        $this->stockedVariant($other['organization'], 'Cola', [], '1');

        $this->assertSame(['Cola'], $this->names('stock=low'));
        $this->assertSame(['Cola'], $this->names('stock=out'));
        $this->getJson('/api/v1/products?with_stock=1')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.variants.0.stock.total', '0.000');
    }

    public function test_the_export_follows_the_stock_filter(): void
    {
        $this->stocked('Juice', '7');
        $this->stocked('Tea', '0');

        $csv = $this->get('/api/v1/products?stock=out&export=csv')->assertOk()->streamedContent();
        $this->assertStringContainsString('Tea', $csv);
        $this->assertStringNotContainsString('Juice', $csv);
    }
}
