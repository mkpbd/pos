<?php

namespace App\Modules\Shipping\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * BD3: a store shoppers may collect an online order from (click & collect).
 *
 * @property string $id
 * @property string $organization_id
 * @property string $store_id
 * @property string $name
 * @property ?string $instructions
 * @property bool $is_active
 * @property int $sort_order
 */
#[Fillable(['organization_id', 'store_id', 'name', 'instructions', 'is_active', 'sort_order'])]
class PickupPoint extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    protected $attributes = [
        'is_active' => true,
        'sort_order' => 0,
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'sort_order' => 'integer',
        ];
    }
}
