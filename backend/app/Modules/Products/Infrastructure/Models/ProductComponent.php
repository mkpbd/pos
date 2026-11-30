<?php

namespace App\Modules\Products\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * SC9: one line of a kit's bill of materials — `quantity` of the component variant per kit.
 *
 * @property string $id
 * @property string $kit_variant_id
 * @property string $component_variant_id
 * @property string $quantity
 * @property int $sort
 */
#[Fillable(['organization_id', 'kit_variant_id', 'component_variant_id', 'quantity', 'sort'])]
class ProductComponent extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return ['quantity' => 'decimal:3', 'sort' => 'integer'];
    }
}
