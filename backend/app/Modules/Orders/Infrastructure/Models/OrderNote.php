<?php

namespace App\Modules\Orders\Infrastructure\Models;

use App\Modules\Sales\Infrastructure\Models\AppendOnly;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * WO3: a staff note on a web order — internal, never shown to the shopper. Append-only.
 *
 * @property string $id
 * @property string $order_id
 * @property string $body
 * @property ?string $actor_user_id
 * @property CarbonImmutable $created_at
 */
#[Table(timestamps: false)]
#[Fillable(['organization_id', 'order_id', 'body', 'actor_user_id', 'created_at'])]
class OrderNote extends Model
{
    use AppendOnly, BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return ['created_at' => 'immutable_datetime'];
    }
}
