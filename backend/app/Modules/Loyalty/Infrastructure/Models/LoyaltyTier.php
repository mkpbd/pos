<?php

namespace App\Modules\Loyalty\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * LOY2: a loyalty tier — reached at `min_points` lifetime earned points, adds `bonus_percent`
 * to every earn (Gold at 1,000 points, +50 %: a sale that earns 12 points earns 18).
 *
 * @property string $id
 * @property string $name
 * @property int $min_points
 * @property int $bonus_percent
 */
#[Fillable(['organization_id', 'name', 'min_points', 'bonus_percent'])]
class LoyaltyTier extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return [
            'min_points' => 'integer',
            'bonus_percent' => 'integer',
        ];
    }
}
