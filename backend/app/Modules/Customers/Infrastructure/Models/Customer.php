<?php

namespace App\Modules\Customers\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Registered customer. Sales without a customer are walk-in sales.
 *
 * @property string $id
 * @property ?string $customer_group_id
 * @property string $code
 * @property string $name
 * @property ?string $phone
 * @property ?string $email
 * @property ?string $address
 * @property ?string $tax_number
 * @property ?string $credit_limit CT1: the customer's own limit; null follows the group (creditLimit())
 * @property string $opening_balance
 * @property ?string $notes
 * @property bool $is_active
 * @property ?CarbonImmutable $date_of_birth LOY2: for birthday points
 * @property ?string $merged_into_id CU1c: the customer this archived duplicate was merged into
 * @property ?CarbonImmutable $merged_at
 */
#[Fillable([
    'organization_id', 'customer_group_id', 'code', 'name', 'phone', 'email', 'address', 'tax_number',
    'credit_limit', 'opening_balance', 'notes', 'is_active', 'date_of_birth',
])]
class Customer extends Model
{
    use BelongsToOrganization, HasUuids, SoftDeletes, TracksAuthor;

    protected $attributes = [
        'opening_balance' => '0',
        'is_active' => true,
    ];

    protected function casts(): array
    {
        return [
            'credit_limit' => 'decimal:2',
            'opening_balance' => 'decimal:2',
            'is_active' => 'boolean',
            'date_of_birth' => 'immutable_date',
            'merged_at' => 'immutable_datetime',
        ];
    }

    /**
     * @return BelongsTo<CustomerGroup, $this>
     */
    public function group(): BelongsTo
    {
        return $this->belongsTo(CustomerGroup::class, 'customer_group_id');
    }

    /** CT1: how much the customer may owe: their own limit, else their group's, else nothing. */
    public function creditLimit(): string
    {
        return $this->credit_limit ?? $this->loadMissing('group')->group?->credit_limit ?? '0.00';
    }

    /** CT1: in how many days a credit sale must be paid. */
    public function creditDays(): int
    {
        return $this->loadMissing('group')->group?->credit_days ?? CustomerGroup::DEFAULT_CREDIT_DAYS;
    }

    /**
     * CU1c: who an archived duplicate was merged into.
     *
     * @return BelongsTo<self, $this>
     */
    public function mergedInto(): BelongsTo
    {
        return $this->belongsTo(self::class, 'merged_into_id')->withTrashed();
    }
}
