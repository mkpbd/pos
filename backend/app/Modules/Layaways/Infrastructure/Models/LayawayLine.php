<?php

namespace App\Modules\Layaways\Infrastructure\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * LAY1: one line of a layaway, priced as the till priced it the day it was made.
 *
 * @property string $id
 * @property string $layaway_id
 * @property int $position
 * @property string $variant_id
 * @property string $product_name
 * @property ?string $variant_name
 * @property ?string $sku
 * @property ?string $unit_code
 * @property string $quantity
 * @property string $unit_price
 * @property string $price_source
 * @property string $line_subtotal
 * @property string $discount_amount the whole line discount (manual and promotion)
 * @property string $tax_rate
 * @property string $tax_amount
 * @property string $line_total
 * @property bool $track_stock
 * @property ?string $unit_cost
 * @property ?list<array{batch_id: ?string, quantity: string, unit_cost: string}> $stock_allocations
 */
#[Fillable([
    'layaway_id', 'position', 'variant_id', 'product_name', 'variant_name', 'sku', 'unit_code', 'quantity', 'unit_price', 'price_source',
    'line_subtotal', 'discount_amount', 'tax_rate', 'tax_amount', 'line_total', 'track_stock', 'unit_cost', 'stock_allocations',
])]
class LayawayLine extends Model
{
    use HasUuids;

    protected $table = 'layaway_lines';

    protected function casts(): array
    {
        return [
            'position' => 'integer',
            'quantity' => 'decimal:3',
            'unit_price' => 'decimal:2',
            'line_subtotal' => 'decimal:2',
            'discount_amount' => 'decimal:2',
            'tax_rate' => 'decimal:4',
            'tax_amount' => 'decimal:2',
            'line_total' => 'decimal:2',
            'track_stock' => 'boolean',
            'unit_cost' => 'decimal:4',
            'stock_allocations' => 'array',
        ];
    }
}
