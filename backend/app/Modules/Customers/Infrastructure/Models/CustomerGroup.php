<?php

namespace App\Modules\Customers\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * @property string $id
 * @property string $name
 * @property ?string $description
 * @property string $discount_percent
 * @property ?string $credit_limit CT1: how much each member may owe (null = no credit from the group)
 * @property ?int $credit_days CT1: days to pay a credit sale (null = DEFAULT_CREDIT_DAYS)
 * @property string $price_level ST2c: retail|wholesale — wholesale members pay the wholesale price at the till
 */
#[Fillable(['organization_id', 'name', 'description', 'discount_percent', 'price_level', 'credit_limit', 'credit_days'])]
class CustomerGroup extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    public const DEFAULT_CREDIT_DAYS = 30;

    protected $attributes = [
        'discount_percent' => '0',
        'price_level' => 'retail',
    ];

    protected function casts(): array
    {
        return [
            'discount_percent' => 'decimal:2',
            'credit_limit' => 'decimal:2',
            'credit_days' => 'integer',
        ];
    }

    /**
     * @return HasMany<Customer, $this>
     */
    public function customers(): HasMany
    {
        return $this->hasMany(Customer::class);
    }
}
