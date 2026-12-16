<?php

namespace App\Modules\Products\Tests\Feature;

use App\Modules\Catalog\Infrastructure\Models\Category;
use App\Modules\Catalog\Tests\Concerns\CreatesCatalog;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Products\Application\Contracts\ProductCategoryAssignment;
use App\Modules\Products\Infrastructure\Models\ProductExtraCategory;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * MC1: a product in several categories — one main, the others extra.
 */
class ProductCategoriesTest extends TestCase
{
    use CreatesCatalog, InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    /** @var array<string, mixed> */
    private array $tenant;

    /** @var array<string, mixed> */
    private array $catalog;

    private string $main;

    private string $eid;

    private string $sale;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenant = $this->provisionTenant();
        $this->catalog = $this->createCatalog($this->tenant['organization']);
        $this->main = $this->catalog['category']->id;
        /** @var User $admin */
        $admin = $this->tenant['admin'];
        $this->actingAsUser($admin);
        $this->eid = $this->newCategory('Eid collection');
        $this->sale = $this->newCategory('Sale');
    }

    private function newCategory(string $name, array $extra = []): string
    {
        return $this->postJson('/api/v1/categories', ['name' => $name] + $extra)->assertCreated()->json('data.id');
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function payload(array $overrides = []): array
    {
        return $overrides + [
            'name' => 'Polo', 'type' => 'standard', 'unit_id' => $this->catalog['unit']->id, 'category_id' => $this->main,
            'variants' => [['sku' => 'POLO', 'purchase_price' => '1.00', 'selling_price' => '2.00']],
        ];
    }

    /**
     * @param  array<string, mixed>  $product
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function update(array $product, array $overrides): array
    {
        return $this->payload($overrides + ['variants' => [['id' => $product['variants'][0]['id'], 'sku' => 'POLO', 'purchase_price' => '1.00', 'selling_price' => '2.00']]]);
    }

    public function test_a_product_is_saved_kept_and_cleared_in_extra_categories(): void
    {
        // The main category among the extra ones is not stored twice.
        $product = $this->postJson('/api/v1/products', $this->payload(['extra_category_ids' => [$this->eid, $this->main, $this->sale]]))
            ->assertCreated()
            ->assertJsonPath('data.category.name', 'Beverages')
            ->assertJsonPath('data.extra_categories', [['id' => $this->eid, 'name' => 'Eid collection'], ['id' => $this->sale, 'name' => 'Sale']])
            ->json('data');
        $url = "/api/v1/products/{$product['id']}";

        // The list filter finds it by its main and by each extra category, once.
        foreach ([$this->main, $this->eid, $this->sale] as $id) {
            $this->getJson("/api/v1/products?category_id={$id}")->assertOk()->assertJsonCount(1, 'data')
                ->assertJsonCount(2, 'data.0.extra_categories');
        }

        // Left out = kept (older clients, imports, the variant grid).
        $this->putJson($url, $this->update($product, []))->assertOk()->assertJsonCount(2, 'data.extra_categories');

        $this->putJson($url, $this->update($product, ['extra_category_ids' => [$this->sale]]))->assertOk()
            ->assertJsonPath('data.extra_categories', [['id' => $this->sale, 'name' => 'Sale']]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'product.updated', 'subject_id' => $product['id']]);
        $this->getJson("/api/v1/products?category_id={$this->eid}")->assertOk()->assertJsonCount(0, 'data');

        $this->putJson($url, $this->update($product, ['extra_category_ids' => []]))->assertOk()->assertJsonPath('data.extra_categories', []);
    }

    public function test_extra_categories_need_a_main_one_and_must_be_active_categories_of_the_shop(): void
    {
        $this->postJson('/api/v1/products', $this->payload(['category_id' => null, 'extra_category_ids' => [$this->eid]]))
            ->assertStatus(422)->assertJsonPath('error.details.extra_category_ids', ['Choose the main category first.']);

        $closed = $this->newCategory('Closed', ['is_active' => false]);
        $this->postJson('/api/v1/products', $this->payload(['extra_category_ids' => [$this->eid, $closed]]))
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['extra_category_ids.1']]]);

        $other = $this->provisionTenant();
        $foreign = $this->createCatalog($other['organization'])['category']->id;
        $this->actingAsUser($this->tenant['admin']);
        $this->postJson('/api/v1/products', $this->payload(['extra_category_ids' => [$foreign]]))
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['extra_category_ids.0']]]);
        $this->assertSame(0, ProductExtraCategory::query()->withoutGlobalScope('organization')->count());

        // A category deactivated later does not block editing its products.
        $product = $this->postJson('/api/v1/products', $this->payload(['extra_category_ids' => [$this->eid]]))->assertCreated()->json('data');
        Category::query()->whereKey($this->eid)->update(['is_active' => false]);
        $this->putJson("/api/v1/products/{$product['id']}", $this->update($product, ['extra_category_ids' => [$this->eid]]))->assertOk();
    }

    public function test_changing_the_main_category_elsewhere_keeps_the_list_consistent(): void
    {
        $product = $this->postJson('/api/v1/products', $this->payload(['extra_category_ids' => [$this->eid, $this->sale]]))->assertCreated()->json('data');
        $extras = fn () => $this->getJson("/api/v1/products/{$product['id']}")->assertOk()->json('data.extra_categories.*.name');

        // Bulk edit to an extra category: it becomes the main one only.
        $this->postJson('/api/v1/products/bulk', ['product_ids' => [$product['id']], 'changes' => ['category_id' => $this->eid]])->assertOk();
        $this->assertSame(['Sale'], $extras());

        // The AI suggestions' path.
        app(ProductCategoryAssignment::class)->assign($this->tenant['organization']->id, [['product_id' => $product['id'], 'category_id' => $this->sale]]);
        $this->assertSame([], $extras());

        // Uncategorised: no category at all.
        $this->putJson("/api/v1/products/{$product['id']}", $this->update($product, ['extra_category_ids' => [$this->eid]]))->assertOk();
        $this->postJson('/api/v1/products/bulk', ['product_ids' => [$product['id']], 'changes' => ['category_id' => null]])->assertOk();
        $this->assertSame([], $extras());
    }

    public function test_a_category_used_as_an_extra_one_cannot_be_deleted(): void
    {
        $this->postJson('/api/v1/products', $this->payload(['extra_category_ids' => [$this->eid]]))->assertCreated();

        $this->deleteJson("/api/v1/categories/{$this->eid}")->assertStatus(422)->assertJsonPath('error.code', 'IN_USE');
        $this->deleteJson("/api/v1/categories/{$this->sale}")->assertNoContent();
    }

    public function test_the_till_and_labels_find_products_by_an_extra_category(): void
    {
        $product = $this->postJson('/api/v1/products', $this->payload(['extra_category_ids' => [$this->eid]]))->assertCreated()->json('data');
        $store = $this->mainStoreId($this->tenant['organization']);

        $this->getJson("/api/v1/pos/catalog?store_id={$store}&category_id={$this->eid}")->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.variant_id', $product['variants'][0]['id']);
        $this->getJson("/api/v1/pos/catalog?store_id={$store}&category_id={$this->sale}")->assertOk()->assertJsonCount(0, 'data');
        $this->assertCount(1, $this->getJson("/api/v1/products/labels?category_id={$this->eid}")->assertOk()->json('data.labels'));
    }
}
