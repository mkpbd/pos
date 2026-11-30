<?php

namespace App\Modules\Products\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\ChangesStorefrontContent;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * The sellable unit of a product. Prices are decimal strings (NUMERIC), never floats.
 *
 * @property string $id
 * @property string $product_id
 * @property string $sku
 * @property ?string $name
 * @property array<string, string> $option_values
 * @property string $purchase_price
 * @property string $selling_price
 * @property ?string $wholesale_price
 * @property string $reorder_level
 * @property ?int $weight_grams BD2a: delivery weight; null = not set (counts 0)
 * @property bool $is_active
 * @property int $sort_order
 */
#[Fillable([
    'organization_id', 'product_id', 'sku', 'name', 'option_values', 'purchase_price', 'selling_price',
    'wholesale_price', 'reorder_level', 'is_active', 'sort_order', 'weight_grams',
])]
class ProductVariant extends Model
{
    use BelongsToOrganization, ChangesStorefrontContent, HasUuids, SoftDeletes;

    protected $attributes = [
        'option_values' => '{}',
        'reorder_level' => '0',
        'is_active' => true,
        'sort_order' => 0,
    ];

    protected function casts(): array
    {
        return [
            'option_values' => 'array',
            'purchase_price' => 'decimal:2',
            'selling_price' => 'decimal:2',
            'wholesale_price' => 'decimal:2',
            'reorder_level' => 'decimal:3',
            'weight_grams' => 'integer',
            'is_active' => 'boolean',
            'sort_order' => 'integer',
        ];
    }

    /**
     * @return BelongsTo<Product, $this>
     */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /**
     * @return HasMany<ProductBarcode, $this>
     */
    public function barcodes(): HasMany
    {
        return $this->hasMany(ProductBarcode::class, 'variant_id');
    }

    /**
     * ST2c: quantity breaks, lowest first.
     *
     * @return HasMany<ProductPriceTier, $this>
     */
    public function priceTiers(): HasMany
    {
        return $this->hasMany(ProductPriceTier::class, 'variant_id')->orderBy('min_quantity');
    }

    /**
     * ST2c: per-branch selling prices.
     *
     * @return HasMany<ProductBranchPrice, $this>
     */
    public function branchPrices(): HasMany
    {
        return $this->hasMany(ProductBranchPrice::class, 'variant_id');
    }

    /**
     * SC9: the kit's bill of materials (empty = not a kit).
     *
     * @return HasMany<ProductComponent, $this>
     */
    public function components(): HasMany
    {
        return $this->hasMany(ProductComponent::class, 'kit_variant_id')->orderBy('sort');
    }

    /**
     * SC9: the bill-of-materials lines that use this variant as a component.
     *
     * @return HasMany<ProductComponent, $this>
     */
    public function kitUsages(): HasMany
    {
        return $this->hasMany(ProductComponent::class, 'component_variant_id');
    }
}
