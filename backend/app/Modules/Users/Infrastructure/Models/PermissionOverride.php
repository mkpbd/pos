<?php

namespace App\Modules\Users\Infrastructure\Models;

use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * AC1: an org-wide grant or deny of one catalog permission for one user (permission_user).
 * Read model: rows are written by AssignUserAccess.
 *
 * @property string $user_id
 * @property string $permission_name
 * @property string $effect `grant` | `deny`
 * @property ?string $created_by
 * @property ?Carbon $created_at
 */
#[Table(name: 'permission_user', key: false, incrementing: false)]
class PermissionOverride extends Model
{
    public const GRANT = 'grant';

    public const DENY = 'deny';
}
