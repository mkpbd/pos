<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * A public / company holiday; branch_id NULL = every branch.
 *
 * @property string $id
 * @property ?string $branch_id
 * @property Carbon $date
 * @property string $name
 */
#[Fillable(['organization_id', 'branch_id', 'date', 'name'])]
class Holiday extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    protected function casts(): array
    {
        return ['date' => 'date'];
    }
}
