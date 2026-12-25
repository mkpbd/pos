<?php

namespace App\Modules\Customers\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * CU1b: a staff note on a customer — internal, never shown to the customer.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $customer_id
 * @property string $body
 * @property bool $is_pinned
 * @property ?string $created_by
 * @property ?string $updated_by
 * @property CarbonImmutable $created_at
 * @property CarbonImmutable $updated_at
 */
#[Fillable(['organization_id', 'customer_id', 'body', 'is_pinned'])]
class CustomerNote extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    protected $attributes = ['is_pinned' => false];

    protected function casts(): array
    {
        return [
            'is_pinned' => 'boolean',
            'created_at' => 'immutable_datetime',
            'updated_at' => 'immutable_datetime',
        ];
    }
}
