<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * A kind of leave with its yearly quota: `fixed` (days_per_year, NULL = no limit) or `earned`
 * (1 day per `earned_leave_days_per` days worked).
 *
 * @property string $id
 * @property string $name
 * @property string $code
 * @property bool $paid
 * @property ?string $days_per_year
 * @property string $accrual
 * @property ?string $carry_forward_max
 * @property bool $requires_document
 * @property bool $is_active
 */
#[Fillable(['organization_id', 'name', 'code', 'paid', 'days_per_year', 'accrual', 'carry_forward_max', 'requires_document', 'is_active'])]
class LeaveType extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    protected $attributes = [
        'paid' => true,
        'accrual' => 'fixed',
        'requires_document' => false,
        'is_active' => true,
    ];

    protected function casts(): array
    {
        return [
            'paid' => 'boolean',
            'days_per_year' => 'decimal:1',
            'carry_forward_max' => 'decimal:1',
            'requires_document' => 'boolean',
            'is_active' => 'boolean',
        ];
    }

    public function isLimited(): bool
    {
        return $this->accrual === 'earned' || $this->days_per_year !== null;
    }
}
