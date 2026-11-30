<?php

namespace App\Modules\Inventory\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * The organization's replenishment settings (SC1). At most one row; missing = defaults. SC6: also
 * the write-off approval limit (value at cost above which a write-off waits for approval; 0 = always).
 * SC8: the reorder forecast method (`recent` | `seasonal`) and the trend clamp.
 *
 * @property string $id
 * @property ?string $source_store_id
 * @property int $coverage_days
 * @property int $velocity_days
 * @property int $safety_days
 * @property string $write_off_approval_limit
 * @property string $forecast_method
 * @property string $trend_min
 * @property string $trend_max
 */
#[Fillable(['organization_id', 'source_store_id', 'coverage_days', 'velocity_days', 'safety_days', 'write_off_approval_limit', 'forecast_method', 'trend_min', 'trend_max'])]
class ReplenishmentSettings extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    public const DEFAULTS = ['source_store_id' => null, 'coverage_days' => 14, 'velocity_days' => 30, 'safety_days' => 3, 'write_off_approval_limit' => '5000.00',
        'forecast_method' => 'seasonal', 'trend_min' => '0.50', 'trend_max' => '2.00'];

    protected $table = 'replenishment_settings';

    protected function casts(): array
    {
        return [
            'coverage_days' => 'integer',
            'velocity_days' => 'integer',
            'safety_days' => 'integer',
            'write_off_approval_limit' => 'decimal:2',
            'trend_min' => 'decimal:2',
            'trend_max' => 'decimal:2',
        ];
    }
}
