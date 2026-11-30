<?php

namespace App\Modules\Purchasing\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * A demand event (SC8): days on which the reorder forecast is lifted (or lowered) by
 * `uplift_percent`, for every category (`category_ids` null) or the listed ones and below.
 *
 * @property string $id
 * @property string $name
 * @property Carbon $starts_on
 * @property Carbon $ends_on
 * @property string $uplift_percent
 * @property ?list<string> $category_ids
 * @property ?string $notes
 * @property ?Carbon $created_at
 * @property ?Carbon $updated_at
 */
#[Fillable(['organization_id', 'name', 'starts_on', 'ends_on', 'uplift_percent', 'category_ids', 'notes'])]
class DemandEvent extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    /** Names the UI offers; any name is allowed. No dates are seeded (the owner enters them). */
    public const PRESETS = ['Ramadan', 'Eid-ul-Fitr', 'Eid-ul-Adha', 'Pohela Boishakh', 'Durga Puja', 'Winter'];

    protected $table = 'demand_events';

    protected function casts(): array
    {
        return [
            'starts_on' => 'date',
            'ends_on' => 'date',
            'uplift_percent' => 'decimal:2',
            'category_ids' => 'array',
        ];
    }
}
