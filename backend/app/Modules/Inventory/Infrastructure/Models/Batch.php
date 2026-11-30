<?php

namespace App\Modules\Inventory\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * @property string $id
 * @property string $organization_id
 * @property string $variant_id
 * @property string $batch_number
 * @property ?Carbon $manufactured_on
 * @property ?Carbon $expires_on
 * @property ?Carbon $recalled_at SC6: set by a recall (kept after the recall is lifted)
 * @property ?string $recall_reason
 * @property bool $recall_blocks_sales the ledger never allocates the batch to a sale while true
 * @property ?string $recalled_by
 * @property int $recall_count how many times the batch was recalled (numbers customer notices)
 * @property ?Carbon $recall_lifted_at
 * @property ?string $recall_lifted_by
 * @property ?string $recall_lift_note
 */
#[Fillable(['organization_id', 'variant_id', 'batch_number', 'manufactured_on', 'expires_on'])]
class Batch extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return [
            'manufactured_on' => 'date',
            'expires_on' => 'date',
            'recalled_at' => 'datetime',
            'recall_blocks_sales' => 'boolean',
            'recall_count' => 'integer',
            'recall_lifted_at' => 'datetime',
        ];
    }

    /** SC6: `none`, `active` (recalled, not lifted) or `lifted`. */
    public function recallState(): string
    {
        return match (true) {
            $this->recalled_at === null => 'none',
            $this->recall_lifted_at !== null => 'lifted',
            default => 'active',
        };
    }
}
