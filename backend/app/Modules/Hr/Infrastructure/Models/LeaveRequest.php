<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * @property string $id
 * @property string $organization_id
 * @property string $employee_id
 * @property string $leave_type_id
 * @property Carbon $starts_on
 * @property Carbon $ends_on
 * @property bool $half_day
 * @property string $days
 * @property ?string $reason
 * @property string $status
 * @property ?string $requested_by
 * @property ?string $decided_by
 * @property ?Carbon $decided_at
 * @property ?string $decision_note
 * @property Carbon $created_at
 */
#[Fillable([
    'organization_id', 'employee_id', 'leave_type_id', 'starts_on', 'ends_on', 'half_day', 'days', 'reason', 'status',
    'requested_by', 'decided_by', 'decided_at', 'decision_note',
])]
class LeaveRequest extends Model
{
    use BelongsToOrganization, HasUuids;

    public const STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];

    protected $attributes = [
        'status' => 'pending',
        'half_day' => false,
    ];

    protected function casts(): array
    {
        return [
            'starts_on' => 'date',
            'ends_on' => 'date',
            'half_day' => 'boolean',
            'days' => 'decimal:1',
            'decided_at' => 'datetime',
        ];
    }
}
