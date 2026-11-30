<?php

namespace App\Modules\Inventory\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * A shelf / bin location in a store (SC7). `sort_order` is the walking order that pick,
 * put-away and count lists follow; codes are unique per store, ignoring case.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $store_id
 * @property string $code
 * @property ?string $name
 * @property ?string $zone
 * @property int $sort_order
 * @property bool $is_active
 * @property ?Carbon $updated_at
 */
#[Fillable(['organization_id', 'store_id', 'code', 'name', 'zone', 'sort_order', 'is_active'])]
class StorageLocation extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    protected $attributes = ['is_active' => true, 'sort_order' => 0];

    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
            'is_active' => 'boolean',
        ];
    }
}
