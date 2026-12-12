<?php

namespace App\Modules\Layaways\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use LogicException;

/**
 * LAY1: money of a layaway — a `deposit` taken (in), a `refund` paid back on cancellation
 * (out) or the `forfeit` kept then (no money moves; method null). Append-only (DB trigger).
 *
 * @property string $id
 * @property string $organization_id
 * @property string $layaway_id
 * @property string $kind
 * @property ?string $method
 * @property ?string $wallet
 * @property string $amount
 * @property ?string $reference
 * @property ?string $created_by
 * @property Carbon $created_at
 */
#[Fillable(['id', 'organization_id', 'layaway_id', 'kind', 'method', 'wallet', 'amount', 'reference', 'created_by', 'created_at'])]
class LayawayPayment extends Model
{
    use BelongsToOrganization, HasUuids;

    public const UPDATED_AT = null;

    protected $table = 'layaway_payments';

    protected function casts(): array
    {
        return ['amount' => 'decimal:2', 'created_at' => 'datetime'];
    }

    protected static function booted(): void
    {
        $guard = fn () => throw new LogicException('layaway_payments is append-only.');
        static::updating($guard);
        static::deleting($guard);
    }
}
