<?php

namespace App\Modules\Products\Tests\Feature;

use App\Modules\OnlineCatalog\Infrastructure\Models\VariantListing;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Products\Infrastructure\Models\Product;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\Role;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * RP1: a new product carries the online store's regular price (compare-at) from the create form:
 * saved with the product for users who manage the online catalog, above the selling price, the
 * same for every variant made from options, ignored for others, and nothing saved on a refusal.
 */
class RegularPriceTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    /** @return array<string, mixed> */
    private function payload(string $unitId, array $row, array $extra = []): array
    {
        return $extra + [
            'name' => 'Baby romper',
            'type' => 'standard',
            'unit_id' => $unitId,
            'variants' => [$row + ['sku' => 'ROMP', 'purchase_price' => '300.00', 'selling_price' => '500.00', 'option_values' => []]],
        ];
    }

    public function test_a_new_product_saves_its_regular_price_with_it(): void
    {
        $tenant = $this->openStore('Berry Kids', 'berry.test');
        $unit = $tenant['unit']->id;

        $simple = $this->postJson('/api/v1/products', $this->payload($unit, ['compare_at_price' => '650']))->assertCreated()->json('data');
        $this->assertSame('650.00', $simple['variants'][0]['compare_at_price']);
        $this->assertSame('650.00', $this->getJson("/api/v1/products/{$simple['id']}")->assertOk()->json('data.variants.0.compare_at_price'));

        // Options: every combination gets the row's regular price.
        $sized = $this->postJson('/api/v1/products', $this->payload($unit, [], [
            'name' => 'Frock',
            'options' => [['name' => 'Size', 'values' => ['S', 'M']]],
            'variants' => [
                ['sku' => null, 'purchase_price' => '300.00', 'selling_price' => '500.00', 'compare_at_price' => '700.50', 'option_values' => ['Size' => 'S']],
                ['sku' => null, 'purchase_price' => '300.00', 'selling_price' => '500.00', 'compare_at_price' => '700.50', 'option_values' => ['Size' => 'M']],
            ],
        ]))->assertCreated()->json('data');
        $this->assertSame(['700.50', '700.50'], array_column($sized['variants'], 'compare_at_price'));

        // Empty or absent: none.
        $plain = $this->postJson('/api/v1/products', $this->payload($unit, ['sku' => 'PLAIN', 'compare_at_price' => null]))->assertCreated()->json('data');
        $this->assertNull($plain['variants'][0]['compare_at_price']);
    }

    public function test_the_regular_price_must_be_above_the_selling_price_and_needs_the_online_catalog_permission(): void
    {
        $tenant = $this->openStore('Berry Kids', 'berry.test');
        $unit = $tenant['unit']->id;

        $this->postJson('/api/v1/products', $this->payload($unit, ['compare_at_price' => '500.00']))
            ->assertUnprocessable()->assertJsonValidationErrors(['variants.0.compare_at_price'], 'error.details');
        $this->postJson('/api/v1/products', $this->payload($unit, ['compare_at_price' => '12.345']))
            ->assertUnprocessable()->assertJsonValidationErrors(['variants.0.compare_at_price'], 'error.details');
        $this->assertSame(0, $this->inTenant($tenant['organization'], fn () => Product::query()->count()), 'Nothing was saved.');

        // products.manage without online_catalog.manage: the product is made, the price ignored.
        $roleId = $this->postJson('/api/v1/roles', ['name' => 'Catalogue clerk', 'permissions' => ['products.view', 'products.manage', 'products.view_cost']])->assertCreated()->json('data.id');
        $clerk = $this->createUserWithRole($tenant['organization'], Role::query()->withoutGlobalScopes()->findOrFail($roleId), [$tenant['branch']->id]);
        $this->actingAsUser($clerk);
        $made = $this->postJson('/api/v1/products', $this->payload($unit, ['compare_at_price' => '650.00']))->assertCreated()->json('data');
        $this->assertSame(0, $this->inTenant($tenant['organization'], fn () => VariantListing::query()->where('variant_id', $made['variants'][0]['id'])->whereNotNull('compare_at_price')->count()));
    }
}
