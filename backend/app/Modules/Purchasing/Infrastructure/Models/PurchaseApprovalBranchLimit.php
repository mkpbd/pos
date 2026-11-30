<?php

namespace App\Modules\Purchasing\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * SC8 §2: a branch's own approval limits (overrides the organization's; at most one per branch).
 *
 * @property string $id
 * @property string $branch_id
 * @property string $auto_approve_limit
 * @property string $manager_limit
 * @property ?Carbon $updated_at
 */
#[Fillable(['organization_id', 'branch_id', 'auto_approve_limit', 'manager_limit'])]
class PurchaseApprovalBranchLimit extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    protected $table = 'purchase_approval_branch_limits';

    protected function casts(): array
    {
        return [
            'auto_approve_limit' => 'decimal:2',
            'manager_limit' => 'decimal:2',
        ];
    }
}
