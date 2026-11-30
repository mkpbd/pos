<?php

namespace App\Modules\Inventory\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * SC9: a kit assembly (`assemble`: components → kits) or break-down (`disassemble`: kits →
 * components). Posted on create and immutable; the opposite kind undoes one.
 *
 * @property string $id
 * @property string $branch_id
 * @property string $store_id
 * @property string $number
 * @property string $kind
 * @property string $kit_variant_id
 * @property string $quantity
 * @property ?string $kit_batch_id
 * @property string $kit_unit_cost
 * @property string $total_cost
 * @property ?string $notes
 * @property ?string $created_by
 * @property Carbon $posted_at
 * @property ?Carbon $created_at
 */
#[Fillable([
    'id', 'organization_id', 'branch_id', 'store_id', 'number', 'kind', 'kit_variant_id', 'quantity', 'kit_batch_id',
    'kit_unit_cost', 'total_cost', 'notes', 'created_by', 'posted_at',
])]
class StockAssembly extends Model
{
    use BelongsToOrganization, HasUuids;

    public const KINDS = ['assemble', 'disassemble'];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3',
            'kit_unit_cost' => 'decimal:4',
            'total_cost' => 'decimal:2',
            'posted_at' => 'datetime',
        ];
    }

    /**
     * @return HasMany<StockAssemblyLine, $this>
     */
    public function lines(): HasMany
    {
        return $this->hasMany(StockAssemblyLine::class)->orderBy('sort');
    }
}
