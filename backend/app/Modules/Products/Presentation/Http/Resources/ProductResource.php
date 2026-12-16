<?php

namespace App\Modules\Products\Presentation\Http\Resources;

use App\Modules\Products\Infrastructure\Models\Product;
use App\Modules\Products\Infrastructure\Models\ProductBarcode;
use App\Modules\Products\Infrastructure\Models\ProductBranchPrice;
use App\Modules\Products\Infrastructure\Models\ProductExtraCategory;
use App\Modules\Products\Infrastructure\Models\ProductImage;
use App\Modules\Products\Infrastructure\Models\ProductPriceTier;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Product with variants, barcodes and images. Catalog references are embedded from the
 * Catalog module's directory ($catalog). Purchase prices are only included for users
 * allowed to see costs.
 *
 * @mixin Product
 */
class ProductResource extends JsonResource
{
    /**
     * @param  array{categories: array<string, mixed>, brands: array<string, mixed>, units: array<string, mixed>, tax_rates: array<string, mixed>}  $catalog
     */
    public function __construct(
        Product $product,
        private readonly array $catalog,
        private readonly bool $withCost,
        /**
         * P1a: per-variant data of the product page: compare-at price, open back-in-stock
         * requests and stock (null without inventory.view). UX2: a list has only `stock`, on request.
         *
         * @var array{compare_at?: array<string, ?string>, back_in_stock?: array<string, int>, stock?: array<string, array<string, mixed>>|null}
         */
        private readonly array $extras = [],
    ) {
        parent::__construct($product);
    }

    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'description' => $this->description,
            'type' => $this->type->value,
            'category' => $this->category_id ? ($this->catalog['categories'][$this->category_id] ?? null) : null,
            // MC1: the categories besides the main one.
            'extra_categories' => $this->whenLoaded('extraCategories', fn () => $this->extraCategories
                ->map(fn (ProductExtraCategory $e) => $this->catalog['categories'][$e->category_id] ?? null)->filter()->values()),
            'brand' => $this->brand_id ? ($this->catalog['brands'][$this->brand_id] ?? null) : null,
            'unit' => $this->catalog['units'][$this->unit_id] ?? null,
            'tax_rate' => $this->tax_rate_id ? ($this->catalog['tax_rates'][$this->tax_rate_id] ?? null) : null,
            'track_stock' => $this->track_stock,
            'track_batches' => $this->track_batches,
            'track_serials' => $this->track_serials,
            'max_discount_percent' => $this->max_discount_percent,
            'open_price' => (bool) $this->open_price,
            'options' => $this->options,
            // P1a: photos by colour and swatch styles.
            'photo_option' => $this->photo_option,
            'option_styles' => (object) ($this->option_styles ?? []),
            'option_images' => $this->whenLoaded('optionImages', fn () => (object) $this->optionImageIds()),
            'is_active' => $this->is_active,
            'archived_at' => $this->deleted_at?->toIso8601String(),
            'variants' => $this->variants->map(fn (ProductVariant $v) => $this->variant($v))->values(),
            'images' => $this->whenLoaded('images', fn () => $this->images->map(fn (ProductImage $i) => [
                'id' => $i->id,
                'url' => $i->url(),
                'original_name' => $i->original_name,
            ])->values()),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function variant(ProductVariant $variant): array
    {
        $data = [
            'id' => $variant->id,
            'sku' => $variant->sku,
            'name' => $variant->name,
            'option_values' => (object) $variant->option_values,
            'purchase_price' => $variant->purchase_price,
            'selling_price' => $variant->selling_price,
            'wholesale_price' => $variant->wholesale_price,
            'reorder_level' => $variant->reorder_level,
            // BD2a: delivery weight in grams (null = not set).
            'weight_grams' => $variant->weight_grams,
            'barcodes' => $variant->barcodes->pluck('barcode')->values(),
            // ST2c: the pack barcodes among them (units > 1), e.g. a carton of 24; SC8: `id` = a purchase line's pack_barcode_id.
            'packs' => $variant->barcodes->filter(fn (ProductBarcode $b) => Decimal::compare($b->units, '1') > 0)
                ->map(fn (ProductBarcode $b) => ['id' => $b->id, 'barcode' => $b->barcode, 'units' => $b->units, 'pack_name' => $b->pack_name, 'price' => $b->price])->values(),
            'is_active' => $variant->is_active,
            // SC9: has a bill of materials / how many kits use it as a component (withCount, no N+1).
            'is_kit' => (int) ($variant->components_count ?? 0) > 0,
            'used_in_kits_count' => (int) ($variant->kit_usages_count ?? 0),
        ];
        // ST2c: quantity breaks and branch prices (product page / save responses).
        if ($variant->relationLoaded('priceTiers')) {
            $data['price_tiers'] = $variant->priceTiers->map(fn (ProductPriceTier $t) => ['min_quantity' => $t->min_quantity, 'price' => $t->price])->values();
        }
        if ($variant->relationLoaded('branchPrices')) {
            $data['branch_prices'] = $variant->branchPrices->map(fn (ProductBranchPrice $b) => ['branch_id' => $b->branch_id, 'price' => $b->price])->values();
        }

        if (! $this->withCost) {
            unset($data['purchase_price']);
        }
        if (isset($this->extras['compare_at'], $this->extras['back_in_stock'])) {
            $data['compare_at_price'] = $this->extras['compare_at'][$variant->id] ?? null;
            $data['back_in_stock_open'] = $this->extras['back_in_stock'][$variant->id] ?? 0;
        }
        if (array_key_exists('stock', $this->extras)) {
            $data['stock'] = $this->track_stock ? ($this->extras['stock'][$variant->id] ?? null) : null;
        }

        return $data;
    }

    /**
     * Image ids per value of the photo option (values of other options or no longer defined
     * are left out).
     *
     * @return array<string, list<string>>
     */
    private function optionImageIds(): array
    {
        $option = null;
        foreach ($this->options ?? [] as $o) {
            if ($this->photo_option !== null && mb_strtolower($o['name']) === mb_strtolower($this->photo_option)) {
                $option = $o;
            }
        }
        if ($option === null) {
            return [];
        }
        $values = [];
        foreach ($option['values'] as $value) {
            $values[mb_strtolower((string) $value)] = (string) $value;
        }

        $result = [];
        foreach ($this->optionImages as $row) {
            $value = $values[mb_strtolower($row->option_value)] ?? null;
            if ($value !== null && mb_strtolower($row->option_name) === mb_strtolower($option['name'])) {
                $result[$value][] = $row->image_id;
            }
        }

        return $result;
    }
}
