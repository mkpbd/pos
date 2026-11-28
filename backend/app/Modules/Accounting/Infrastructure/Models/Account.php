<?php

namespace App\Modules\Accounting\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * One account of an organization's chart. System accounts (system_key set) are the ones the
 * posting rules use: they can be renamed but not retyped or deleted.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $code
 * @property string $name
 * @property string $type
 * @property ?string $parent_id
 * @property ?string $system_key
 * @property bool $is_active
 * @property Carbon $created_at
 * @property Carbon $updated_at
 */
#[Fillable(['id', 'organization_id', 'code', 'name', 'type', 'parent_id', 'system_key', 'is_active'])]
class Account extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return ['is_active' => 'boolean'];
    }
}
