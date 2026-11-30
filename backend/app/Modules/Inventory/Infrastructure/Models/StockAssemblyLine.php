<?php

namespace App\Modules\Inventory\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * SC9: one component of a posted assembly — the BOM quantity × kit quantity at posting time,
 * its cost and the batches it left from (assemble) or came back to (disassemble).
 *
 * @property string $id
 * @property string $stock_assembly_id
 * @property string $component_variant_id
 * @property string $quantity
 * @property string $unit_cost
 * @property string $total_cost
 * @property list<array{batch_id: ?string, quantity: string, unit_cost: string}> $allocations
 * @property int $sort
 */
#[Table(timestamps: false)]
#[Fillable(['organization_id', 'stock_assembly_id', 'component_variant_id', 'quantity', 'unit_cost', 'total_cost', 'allocations', 'sort'])]
class StockAssemblyLine extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3',
            'unit_cost' => 'decimal:4',
            'total_cost' => 'decimal:2',
            'allocations' => 'array',
            'sort' => 'integer',
        ];
    }
}
