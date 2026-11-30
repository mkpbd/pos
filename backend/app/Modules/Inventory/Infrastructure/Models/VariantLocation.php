<?php

namespace App\Modules\Inventory\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * A home location of a variant in a store (SC7): at most one primary (partial unique index),
 * the others are overflow locations in `sort` order.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $store_id
 * @property string $variant_id
 * @property string $location_id
 * @property bool $is_primary
 * @property int $sort
 */
#[Fillable(['organization_id', 'store_id', 'variant_id', 'location_id', 'is_primary', 'sort'])]
class VariantLocation extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return [
            'is_primary' => 'boolean',
            'sort' => 'integer',
        ];
    }
}
