<?php

namespace App\Modules\Products\Application\Actions;

use App\Modules\Catalog\Application\Contracts\CatalogDirectory;
use App\Modules\Products\Infrastructure\Models\Product;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * SC10: the same change on many products at once — main category, categories to add, brand, tax rate, status, max
 * discount, reorder level, or a price move on every variant (set / ± % / ± amount, rounded to
 * a step). One transaction; every product is audited like a single edit (`product.bulk_updated`).
 */
class BulkUpdateProducts
{
    public const MAX_PRODUCTS = 500;

    /** MC2: the limit on categories besides the main one, as on a single product. */
    public const MAX_EXTRA_CATEGORIES = 20;

    public const PRICE_FIELDS = ['selling_price', 'purchase_price', 'wholesale_price'];

    public const PRICE_MODES = ['set', 'percent', 'amount'];

    public const ROUNDINGS = ['0.01', '0.50', '1.00', '5.00', '10.00'];

    private const PRODUCT_FIELDS = ['category_id', 'brand_id', 'tax_rate_id', 'is_active', 'max_discount_percent'];

    private const REFERENCE_LABELS = ['category_id' => 'category', 'brand_id' => 'brand', 'tax_rate_id' => 'tax rate'];

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly CatalogDirectory $catalog,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  list<string>  $productIds
     * @param  array{category_id?: ?string, add_category_ids?: list<string>, brand_id?: ?string, tax_rate_id?: ?string, is_active?: bool, max_discount_percent?: ?string, reorder_level?: string, price?: array{field: string, mode: string, value: string, round?: ?string}}  $changes  validated
     * @return array{products: int, variants: int}
     *
     * @throws ValidationException
     */
    public function __invoke(array $productIds, array $changes): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $this->assertReferences($organizationId, $changes);

        return DB::transaction(function () use ($productIds, $changes) {
            /** @var Collection<int, Product> $products */
            $products = Product::query()->whereKey($productIds)->with(['variants', 'extraCategories'])->lockForUpdate()->get();
            $missing = array_values(array_diff($productIds, $products->modelKeys()));
            if ($missing !== []) {
                throw ValidationException::withMessages(['product_ids' => [__(':count of the chosen products no longer exist.', ['count' => count($missing)])]]);
            }

            $variantsChanged = 0;
            foreach ($products as $product) {
                $before = $this->snapshot($product);

                $product->fill(array_intersect_key($changes, array_flip(self::PRODUCT_FIELDS)));
                // MC2: a product without a category gets the first added one as its main category.
                $product->category_id ??= $changes['add_category_ids'][0] ?? null;
                $product->save();
                $this->addCategories($product, $changes['add_category_ids'] ?? []);

                foreach ($product->variants as $variant) {
                    if (array_key_exists('reorder_level', $changes)) {
                        $variant->reorder_level = Decimal::round((string) $changes['reorder_level'], 3);
                    }
                    if (isset($changes['price'])) {
                        $this->movePrice($product, $variant, $changes['price']);
                    }
                    if ($variant->isDirty()) {
                        $variant->save();
                        $variantsChanged++;
                    }
                }

                [$old, $new] = Changes::between($before, $this->snapshot($product));
                if ($new !== []) {
                    $this->audit->record('product.bulk_updated', $product, $old, $new);
                }
            }

            return ['products' => $products->count(), 'variants' => $variantsChanged];
        });
    }

    /**
     * MC2: the product is shown in these categories too; the ones it has stay.
     *
     * @param  list<string>  $categoryIds
     */
    private function addCategories(Product $product, array $categoryIds): void
    {
        $current = $product->extraCategories->pluck('category_id')->all();
        $added = array_diff($categoryIds, $current, [$product->category_id]);
        if ($added === []) {
            return;
        }
        if (count($current) + count($added) > self::MAX_EXTRA_CATEGORIES) {
            throw ValidationException::withMessages(['changes.add_category_ids' => [__(':product would be in too many categories: at most :max besides the main one.', [
                'product' => $product->name, 'max' => self::MAX_EXTRA_CATEGORIES,
            ])]]);
        }
        foreach ($added as $categoryId) {
            $product->extraCategories->push($product->extraCategories()->create([
                'organization_id' => $product->organization_id, 'category_id' => $categoryId,
            ]));
        }
    }

    /**
     * @param  array{field: string, mode: string, value: string, round?: ?string}  $price
     */
    private function movePrice(Product $product, ProductVariant $variant, array $price): void
    {
        $field = $price['field'];
        $current = $variant->getAttribute($field);
        // A wholesale price that was never set is not moved by a percentage or an amount.
        if ($current === null && $price['mode'] !== 'set') {
            return;
        }
        $value = Decimal::round((string) $price['value'], 2);
        $next = match ($price['mode']) {
            'set' => $value,
            'percent' => Decimal::round(Decimal::mul((string) $current, Decimal::add('1', Decimal::div($value, '100', 6), 6), 6), 2),
            default => Decimal::add((string) $current, $value, 2),
        };
        $step = $price['round'] ?? null;
        if ($step !== null && $step !== '0.01') {
            $next = Decimal::mul(Decimal::round(Decimal::div($next, $step, 6), 0), $step, 2);
        }
        if (Decimal::isNegative($next) || ($field === 'selling_price' && Decimal::isZero($next))) {
            throw ValidationException::withMessages(['changes.price.value' => [__(':product (:sku) would end up at :price.', [
                'product' => $product->name, 'sku' => $variant->sku, 'price' => $next,
            ])]]);
        }
        $variant->setAttribute($field, $next);
    }

    /**
     * @param  array<string, mixed>  $changes
     */
    private function assertReferences(string $organizationId, array $changes): void
    {
        $references = array_filter(array_intersect_key($changes, self::REFERENCE_LABELS), fn ($id) => $id !== null);
        $errors = [];
        foreach ($this->catalog->invalidReferences($organizationId, $references) as $field) {
            $errors["changes.{$field}"] = ['The selected '.self::REFERENCE_LABELS[$field].' does not exist or is inactive.'];
        }
        $add = $changes['add_category_ids'] ?? [];
        if ($add !== []) {
            $active = array_column(array_filter($this->catalog->categories($organizationId), fn (array $c) => $c['is_active']), 'id');
            if (array_diff($add, $active) !== []) {
                $errors['changes.add_category_ids'] = ['The selected category does not exist or is inactive.'];
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function snapshot(Product $product): array
    {
        return $product->only(self::PRODUCT_FIELDS) + [
            // MC1: a new main category leaves the extra ones; no category clears them.
            'extra_category_ids' => $product->extraCategories->pluck('category_id')->sort()->values()->all(),
            'variants' => $product->variants->mapWithKeys(fn (ProductVariant $v) => [$v->sku => [
                'selling_price' => $v->selling_price,
                'purchase_price' => $v->purchase_price,
                'wholesale_price' => $v->wholesale_price,
                'reorder_level' => $v->reorder_level,
            ]])->all(),
        ];
    }
}
