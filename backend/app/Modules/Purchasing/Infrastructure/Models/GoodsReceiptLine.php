<?php

namespace App\Modules\Purchasing\Infrastructure\Models;

use App\Modules\Purchasing\Domain\RejectionReason;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * @property string $id
 * @property string $goods_receipt_id
 * @property ?string $purchase_order_line_id
 * @property string $variant_id
 * @property ?string $batch_id
 * @property string $quantity
 * @property string $returned_quantity
 * @property string $unit_cost
 * @property string $tax_rate
 * @property string $line_subtotal
 * @property string $line_tax
 * @property string $line_total
 * @property string $landed_cost SC3: the line's share of the receipt's charges
 * @property string $landed_unit_cost SC3: effective_unit_cost + landed_cost / (quantity + bonus_quantity) (the cost stock entered at)
 * @property string $discount_percent ST2a: line discount %
 * @property string $bonus_quantity ST2a: free units received on top of the quantity
 * @property string $effective_unit_cost ST2a: unit_cost × (100 − discount %) / 100 × quantity / (quantity + bonus_quantity), 4 dp
 * @property ?list<string> $serials ST2d: serial numbers received (serial-tracked variants)
 * @property string $bill_discount_amount SC4b: the line's share of the receipt's bill discount (in line_subtotal and effective_unit_cost)
 * @property ?string $ordered_unit_cost SC4b: the PO line's net unit cost (cost × (100 − discount %) / 100) when received against an order
 * @property ?string $price_variance_percent SC4b: (received net − ordered net) / ordered net × 100, before the bill discount
 * @property string $rejected_quantity SC5: delivered units rejected at the quality check (`quantity` is what was delivered)
 * @property string $accepted_quantity SC5: quantity − rejected_quantity (generated): what was billed and, with the bonus, stocked
 * @property ?RejectionReason $rejection_reason SC5
 * @property ?string $rejection_note SC5
 * @property ?string $pack_barcode_id SC8: the pack (carton) the delivered quantity was entered in; null = pieces
 * @property ?string $pack_quantity SC8: delivered packs (quantity = pack_quantity × units_per_pack)
 * @property ?string $units_per_pack SC8: snapshot of the pack's units
 * @property ?string $pack_name SC8: snapshot of the pack's name
 * @property ?string $pack_unit_cost SC8: the price per pack when it was given
 */
#[Table(timestamps: false)]
#[Fillable(['organization_id', 'goods_receipt_id', 'purchase_order_line_id', 'variant_id', 'batch_id', 'quantity', 'unit_cost', 'tax_rate', 'line_subtotal', 'line_tax', 'line_total', 'landed_cost', 'landed_unit_cost', 'returned_quantity', 'discount_percent', 'bonus_quantity', 'effective_unit_cost', 'serials', 'bill_discount_amount', 'ordered_unit_cost', 'price_variance_percent', 'rejected_quantity', 'rejection_reason', 'rejection_note', 'pack_barcode_id', 'pack_quantity', 'units_per_pack', 'pack_name', 'pack_unit_cost'])]
class GoodsReceiptLine extends Model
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
            'landed_cost' => 'decimal:2',
            'landed_unit_cost' => 'decimal:4',
            'returned_quantity' => 'decimal:3',
            'discount_percent' => 'decimal:4',
            'bonus_quantity' => 'decimal:3',
            'effective_unit_cost' => 'decimal:4',
            'serials' => 'array',
            'bill_discount_amount' => 'decimal:2',
            'ordered_unit_cost' => 'decimal:4',
            'price_variance_percent' => 'decimal:2',
            'rejected_quantity' => 'decimal:3',
            'accepted_quantity' => 'decimal:3',
            'pack_quantity' => 'decimal:3',
            'units_per_pack' => 'decimal:3',
            'pack_unit_cost' => 'decimal:4',
            'rejection_reason' => RejectionReason::class,
        ];
    }
}
