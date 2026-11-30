<?php

namespace App\Modules\Purchasing\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * @property string $id
 * @property string $purchase_order_id
 * @property string $variant_id
 * @property ?string $requisition_line_id converted from this requisition line (directly or via an RFQ award)
 * @property string $quantity
 * @property string $received_quantity
 * @property string $discount_percent ST2a: line discount %
 * @property string $bonus_quantity ST2a: free units on top of the quantity (never counted against the order)
 * @property string $unit_cost
 * @property string $tax_rate
 * @property string $line_subtotal
 * @property string $line_tax
 * @property string $line_total
 * @property ?string $pack_barcode_id SC8: the pack (carton) the line was ordered in; null = pieces (or the pack was deleted since)
 * @property ?string $pack_quantity SC8: number of packs (quantity = pack_quantity × units_per_pack)
 * @property ?string $units_per_pack SC8: snapshot of the pack's units
 * @property ?string $pack_name SC8: snapshot of the pack's name
 * @property ?string $pack_unit_cost SC8: the price per pack when it was given (unit_cost = pack_unit_cost ÷ units_per_pack)
 */
#[Table(timestamps: false)]
#[Fillable(['organization_id', 'purchase_order_id', 'variant_id', 'requisition_line_id', 'quantity', 'unit_cost', 'tax_rate', 'line_subtotal', 'line_tax', 'line_total', 'received_quantity', 'sort_order', 'discount_percent', 'bonus_quantity', 'pack_barcode_id', 'pack_quantity', 'units_per_pack', 'pack_name', 'pack_unit_cost'])]
class PurchaseOrderLine extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3',
            'unit_cost' => 'decimal:4',
            'tax_rate' => 'decimal:4',
            'line_subtotal' => 'decimal:2',
            'line_tax' => 'decimal:2',
            'line_total' => 'decimal:2',
            'received_quantity' => 'decimal:3',
            'discount_percent' => 'decimal:4',
            'bonus_quantity' => 'decimal:3',
            'pack_quantity' => 'decimal:3',
            'units_per_pack' => 'decimal:3',
            'pack_unit_cost' => 'decimal:4',
        ];
    }
}
