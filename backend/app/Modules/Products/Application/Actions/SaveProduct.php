<?php

namespace App\Modules\Products\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Catalog\Application\Contracts\CatalogDirectory;
use App\Modules\Products\Application\DTOs\ProductData;
use App\Modules\Products\Application\DTOs\VariantData;
use App\Modules\Products\Domain\ProductDefinitionRules;
use App\Modules\Products\Infrastructure\Models\Product;
use App\Modules\Products\Infrastructure\Models\ProductBarcode;
use App\Modules\Products\Infrastructure\Models\ProductBranchPrice;
use App\Modules\Products\Infrastructure\Models\ProductExtraCategory;
use App\Modules\Products\Infrastructure\Models\ProductPriceTier;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Application\Events\CatalogRecordCreated;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Creates or fully replaces a product definition: product fields, its variants
 * (matched by id; omitted variants are archived) and each variant's barcodes.
 * Blank SKUs get the next "SKU-000123" number. Price changes are audited.
 * ST2c: pack barcodes (units + pack name), quantity breaks and branch prices; a list left
 * out (null) is kept, a list sent replaces the stored one.
 * MC1: the same goes for the extra categories (besides the main `category_id`).
 */
class SaveProduct
{
    private const RELATIONS = ['barcodes', 'priceTiers', 'branchPrices'];

    private const REFERENCE_LABELS = [
        'category_id' => 'category',
        'brand_id' => 'brand',
        'unit_id' => 'unit',
        'tax_rate_id' => 'tax rate',
    ];

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly CatalogDirectory $catalog,
        private readonly SequenceGenerator $sequences,
        private readonly AuditTrail $audit,
        private readonly BranchDirectory $branches,
    ) {}

    public function __invoke(?Product $product, ProductData $data): Product
    {
        if ($data->variants === null) {
            if ($product === null) {
                $this->failIf(['variants' => 'A product needs at least one variant.']);
            }

            // PC-01: details only. The stored options and variants are read under lock and saved
            // back as they are, so a page opened before a price change elsewhere (variant grid,
            // bulk edit, online listing, price import) cannot put the old prices back.
            return DB::transaction(fn () => $this->save($product, $data->withVariants($product->options ?: null, $this->storedVariants($product))));
        }

        return $this->save($product, $data);
    }

    private function save(?Product $product, ProductData $data): Product
    {
        $organizationId = $this->tenant->requireOrganization();
        $errors = ProductDefinitionRules::violations($data);
        $errors += $this->referenceViolations($organizationId, $product, $data);
        $errors += $this->extraCategoryViolations($organizationId, $product, $data);
        $errors += $this->packAndBranchViolations($organizationId, $data);
        $this->failIf($errors);

        return DB::transaction(function () use ($product, $data, $organizationId) {
            $creating = $product === null;
            $product ??= new Product(['organization_id' => $organizationId]);
            $existing = $creating ? collect() : $product->variants()->with(self::RELATIONS)->get()->keyBy('id');
            $before = $creating ? [] : $this->snapshot($product, $existing);

            $this->failIf($this->persistenceViolations($organizationId, $data, $existing));

            $product->fill([
                'name' => $data->name,
                'description' => $data->description,
                'type' => $data->type,
                'category_id' => $data->categoryId,
                'brand_id' => $data->brandId,
                'unit_id' => $data->unitId,
                'tax_rate_id' => $data->taxRateId,
                'track_stock' => $data->trackStock,
                'track_batches' => $data->trackBatches,
                'track_serials' => $data->trackSerials,
                'max_discount_percent' => $data->maxDiscountPercent,
                'options' => $data->options,
                'is_active' => $data->isActive,
                'open_price' => $data->openPrice ?? (bool) $product->open_price,
            ])->save();

            $this->syncExtraCategories($product, $data->extraCategoryIds);
            $this->syncVariants($product, $data, $existing, $organizationId);
            if ($creating) {
                // WEB1: the online store gives it a published page (OnlineCatalog).
                event(new CatalogRecordCreated('product', $organizationId, $product->id, $product->name));
            }

            $after = $this->snapshot($product, $product->variants()->with(self::RELATIONS)->get()->keyBy('id'));
            [$old, $new] = Changes::between($before, $after);
            if ($creating || $new !== []) {
                $this->audit->record($creating ? 'product.created' : 'product.updated', $product, $old, $new);
            }

            return $product;
        });
    }

    /**
     * PC-01: the product's variants as stored, locked until the save commits. Pack data goes back
     * with each barcode, so a unit change is still checked against the packs; quantity breaks,
     * branch prices and weights are left out (null = kept).
     *
     * @return list<VariantData>
     */
    private function storedVariants(Product $product): array
    {
        return $product->variants()->with('barcodes')->orderBy('sort_order')->lockForUpdate()->get()
            ->map(fn (ProductVariant $v) => new VariantData(
                id: $v->id,
                sku: $v->sku,
                name: $v->name,
                optionValues: array_map('strval', $v->option_values ?? []),
                purchasePrice: (string) $v->purchase_price,
                sellingPrice: (string) $v->selling_price,
                wholesalePrice: $v->wholesale_price === null ? null : (string) $v->wholesale_price,
                reorderLevel: (string) ($v->reorder_level ?? '0'),
                barcodes: $v->barcodes->pluck('barcode')->all(),
                isActive: (bool) $v->is_active,
                packs: $v->barcodes->mapWithKeys(fn (ProductBarcode $b) => [$b->barcode => [
                    'units' => (string) $b->units, 'pack_name' => $b->pack_name, 'price' => $b->price === null ? null : (string) $b->price,
                ]])->all(),
            ))->values()->all();
    }

    /**
     * Only references that are new or changed must point to active catalog records,
     * so editing a product does not fail because its brand was deactivated later.
     *
     * @return array<string, string>
     */
    private function referenceViolations(string $organizationId, ?Product $product, ProductData $data): array
    {
        $references = [
            'category_id' => $data->categoryId,
            'brand_id' => $data->brandId,
            'unit_id' => $data->unitId,
            'tax_rate_id' => $data->taxRateId,
        ];
        if ($product !== null) {
            $references = array_filter($references, fn (?string $id, string $field) => $id !== $product->getAttribute($field), ARRAY_FILTER_USE_BOTH);
        }

        $errors = [];
        foreach ($this->catalog->invalidReferences($organizationId, $references) as $field) {
            $errors[$field] = 'The selected '.self::REFERENCE_LABELS[$field].' does not exist or is inactive.';
        }

        return $errors;
    }

    /**
     * MC1: extra categories need a main one; like the main one, newly added ones must be active
     * categories of the organization.
     *
     * @return array<string, string>
     */
    private function extraCategoryViolations(string $organizationId, ?Product $product, ProductData $data): array
    {
        $ids = $data->extraCategoryIds ?? [];
        if ($ids === []) {
            return [];
        }
        if ($data->categoryId === null) {
            return ['extra_category_ids' => 'Choose the main category first.'];
        }

        $kept = $product === null ? [] : [...$product->extraCategories()->pluck('category_id')->all(), $product->category_id];
        $added = array_diff($ids, $kept);
        if ($added === []) {
            return [];
        }
        $active = array_column(array_filter($this->catalog->categories($organizationId), fn (array $c) => $c['is_active']), 'id');
        $errors = [];
        foreach (array_diff($added, $active) as $i => $id) {
            $errors["extra_category_ids.{$i}"] = 'The selected category does not exist or is inactive.';
        }

        return $errors;
    }

    /**
     * @param  list<string>|null  $categoryIds  null keeps the stored ones
     */
    private function syncExtraCategories(Product $product, ?array $categoryIds): void
    {
        if ($categoryIds === null) {
            return;
        }
        $current = $product->extraCategories()->get();
        $current->whereNotIn('category_id', $categoryIds)->each->delete();
        foreach (array_diff($categoryIds, $current->pluck('category_id')->all()) as $categoryId) {
            ProductExtraCategory::query()->create([
                'organization_id' => $product->organization_id, 'product_id' => $product->id, 'category_id' => $categoryId,
            ]);
        }
    }

    /**
     * ST2c: pack units are whole unless the product's unit allows decimals; branch prices name
     * branches of the organization.
     *
     * @return array<string, string>
     */
    private function packAndBranchViolations(string $organizationId, ProductData $data): array
    {
        $errors = [];
        $allowDecimal = (bool) ($this->catalog->describe($organizationId, ['units' => [$data->unitId]])['units'][$data->unitId]['allow_decimal'] ?? false);
        $branchIds = [];
        foreach ($data->variants as $i => $variant) {
            foreach ($variant->barcodes as $j => $barcode) {
                $units = $variant->packs[$barcode]['units'] ?? '1';
                if (! $allowDecimal && ! Decimal::isWhole($units)) {
                    $errors["variants.{$i}.barcodes.{$j}.units"] = 'This product is sold in whole units; a pack holds a whole number of them.';
                }
                // SC10: a pack price is charged per unit on the line, so it must divide into whole paisa.
                $price = $variant->packs[$barcode]['price'] ?? null;
                if ($price !== null && Decimal::compare(Decimal::mul(Decimal::round(Decimal::div($price, $units, 6), 2), $units, 2), $price) !== 0) {
                    $errors["variants.{$i}.barcodes.{$j}.price"] = __('A pack price must come to a whole price per unit: :price ÷ :units is not. Try :suggestion.', [
                        'price' => $price, 'units' => Decimal::round($units, 3), 'suggestion' => Decimal::mul(Decimal::round(Decimal::div($price, $units, 6), 2), $units, 2),
                    ]);
                }
            }
            array_push($branchIds, ...array_column($variant->branchPrices ?? [], 'branch_id'));
        }

        $owned = $branchIds === [] ? [] : $this->branches->filterOwned(array_values(array_unique($branchIds)), $organizationId);
        foreach ($data->variants as $i => $variant) {
            foreach ($variant->branchPrices ?? [] as $k => $price) {
                if (! in_array($price['branch_id'], $owned, true)) {
                    $errors["variants.{$i}.branch_prices.{$k}.branch_id"] = 'The selected branch does not exist.';
                }
            }
        }

        return $errors;
    }

    /**
     * @param  Collection<string, ProductVariant>  $existing
     * @return array<string, string>
     */
    private function persistenceViolations(string $organizationId, ProductData $data, Collection $existing): array
    {
        $errors = [];

        foreach ($data->variants as $i => $variant) {
            if ($variant->id !== null && ! $existing->has($variant->id)) {
                $errors["variants.{$i}.id"] = 'This variant does not belong to the product.';
            }
        }

        // SKUs must not collide with live variants of other products (this product's own
        // variants are either kept or archived before new SKUs are written).
        $skus = collect($data->variants)->pluck('sku')->filter()->map(fn (string $s) => mb_strtolower($s));
        if ($skus->isNotEmpty()) {
            $taken = ProductVariant::query()
                ->where('organization_id', $organizationId)
                ->whereIn(DB::raw('lower(sku)'), $skus->all())
                ->whereNotIn('id', $existing->keys()->all())
                ->pluck('sku')
                ->map(fn (string $s) => mb_strtolower($s))
                ->all();

            foreach ($data->variants as $i => $variant) {
                if ($variant->sku !== null && in_array(mb_strtolower($variant->sku), $taken, true)) {
                    $errors["variants.{$i}.sku"] = __('SKU ":sku" is already used by another product.', ['sku' => $variant->sku]);
                }
            }
        }

        // Barcodes must not belong to another product's variants.
        $barcodes = collect($data->variants)->flatMap(fn (VariantData $v) => $v->barcodes)->all();
        if ($barcodes !== []) {
            $taken = ProductBarcode::query()
                ->where('organization_id', $organizationId)
                ->whereIn('barcode', $barcodes)
                ->whereNotIn('variant_id', $existing->keys()->all())
                ->pluck('barcode')
                ->all();

            foreach ($data->variants as $i => $variant) {
                foreach ($variant->barcodes as $j => $barcode) {
                    if (in_array($barcode, $taken, true)) {
                        $errors["variants.{$i}.barcodes.{$j}"] = __('Barcode ":barcode" is already assigned to another product.', ['barcode' => $barcode]);
                    }
                }
            }
        }

        return $errors;
    }

    /**
     * @param  Collection<string, ProductVariant>  $existing
     */
    private function syncVariants(Product $product, ProductData $data, Collection $existing, string $organizationId): void
    {
        $keptIds = collect($data->variants)->pluck('id')->filter()->all();

        // 1. Release everything that is going away before anything new claims it.
        foreach ($existing as $id => $variant) {
            if (! in_array($id, $keptIds, true)) {
                $variant->barcodes()->delete();
                $variant->delete();
            }
        }
        foreach ($data->variants as $variantData) {
            if ($variantData->id !== null) {
                $existing[$variantData->id]->barcodes()->whereNotIn('barcode', $variantData->barcodes)->delete();
            }
        }

        // 2. Upsert variants and add their new barcodes.
        foreach ($data->variants as $position => $variantData) {
            $variant = $variantData->id !== null ? $existing[$variantData->id] : new ProductVariant([
                'organization_id' => $organizationId,
                'product_id' => $product->id,
            ]);

            $variant->fill([
                'sku' => $variantData->sku ?? $variant->sku ?? $this->sequences->next($organizationId, 'sku', 'SKU-'),
                'name' => $variantData->name,
                'option_values' => $this->canonicalOptionValues($data, $variantData),
                // PC-02: no cost sent (user cannot see costs): keep the stored one, 0.00 when new.
                'purchase_price' => $variantData->purchasePrice ?? $variant->purchase_price ?? '0.00',
                'selling_price' => $variantData->sellingPrice,
                'wholesale_price' => $variantData->wholesalePrice,
                'reorder_level' => $variantData->reorderLevel,
                'is_active' => $variantData->isActive,
                'sort_order' => $position,
            ] + ($variantData->setsWeight ? ['weight_grams' => $variantData->weightGrams] : []))->save();

            $current = $variant->barcodes()->pluck('barcode')->all();
            foreach (array_diff($variantData->barcodes, $current) as $barcode) {
                $variant->barcodes()->create(['organization_id' => $organizationId, 'barcode' => $barcode] + ($variantData->packs[$barcode] ?? []));
            }
            // ST2c: barcodes sent as objects set their pack data; plain codes keep theirs.
            foreach (array_intersect_key($variantData->packs, array_flip($current)) as $barcode => $pack) {
                $variant->barcodes()->where('barcode', (string) $barcode)->update($pack);
            }
            $this->syncPriceLists($variant, $variantData, $organizationId);
        }
    }

    /**
     * ST2c: replaces the variant's quantity breaks / branch prices when the list was sent.
     */
    private function syncPriceLists(ProductVariant $variant, VariantData $data, string $organizationId): void
    {
        if ($data->priceTiers !== null) {
            ProductPriceTier::query()->where('variant_id', $variant->id)->delete();
            foreach ($data->priceTiers as $tier) {
                ProductPriceTier::query()->create(['organization_id' => $organizationId, 'variant_id' => $variant->id] + $tier);
            }
        }
        if ($data->branchPrices !== null) {
            ProductBranchPrice::query()->where('variant_id', $variant->id)->delete();
            foreach ($data->branchPrices as $price) {
                ProductBranchPrice::query()->create(['organization_id' => $organizationId, 'variant_id' => $variant->id] + $price);
            }
        }
    }

    /**
     * Stores option names and values with the spelling used in the product's option definitions.
     *
     * @return array<string, string>
     */
    private function canonicalOptionValues(ProductData $data, VariantData $variant): array
    {
        if ($data->options === null) {
            return [];
        }

        $values = array_change_key_case($variant->optionValues, CASE_LOWER);
        $canonical = [];
        foreach ($data->options as $option) {
            $given = mb_strtolower($values[mb_strtolower($option['name'])]);
            foreach ($option['values'] as $value) {
                if (mb_strtolower($value) === $given) {
                    $canonical[$option['name']] = $value;
                }
            }
        }

        return $canonical;
    }

    /**
     * @param  Collection<string, ProductVariant>  $variants
     * @return array<string, mixed>
     */
    private function snapshot(Product $product, Collection $variants): array
    {
        $values = $product->only(['name', 'category_id', 'brand_id', 'unit_id', 'tax_rate_id', 'track_stock', 'track_batches', 'track_serials', 'max_discount_percent', 'open_price', 'is_active']);
        $values['type'] = $product->type->value;
        $values['extra_category_ids'] = $product->extraCategories()->pluck('category_id')->sort()->values()->all();
        $values['variants'] = $variants->mapWithKeys(fn (ProductVariant $v) => [$v->sku => [
            'purchase_price' => $v->purchase_price,
            'selling_price' => $v->selling_price,
            'wholesale_price' => $v->wholesale_price,
            'weight_grams' => $v->weight_grams,
            'is_active' => $v->is_active,
            'barcodes' => $v->barcodes->pluck('barcode')->sort()->values()->all(),
            // ST2c: pack barcodes, quantity breaks and branch prices are audited like prices.
            'packs' => $v->barcodes->filter(fn (ProductBarcode $b) => Decimal::compare($b->units, '1') !== 0)
                ->mapWithKeys(fn (ProductBarcode $b) => [$b->barcode => trim($b->units.' '.$b->pack_name.($b->price === null ? '' : ' @ '.$b->price))])->sortKeys()->all(),
            'price_tiers' => $v->priceTiers->map(fn (ProductPriceTier $t) => "{$t->min_quantity}: {$t->price}")->values()->all(),
            'branch_prices' => $v->branchPrices->mapWithKeys(fn (ProductBranchPrice $b) => [$b->branch_id => $b->price])->sortKeys()->all(),
        ]])->sortKeys()->all();

        return $values;
    }

    /**
     * @param  array<string, string>  $errors
     */
    private function failIf(array $errors): void
    {
        if ($errors !== []) {
            throw ValidationException::withMessages(array_map(fn (string $m) => [$m], $errors));
        }
    }
}
