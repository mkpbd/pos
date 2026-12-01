<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * One employee's attendance on one day (unique per employee and date).
 *
 * @property string $id
 * @property string $branch_id
 * @property string $employee_id
 * @property Carbon $date
 * @property string $status
 * @property ?Carbon $clock_in_at
 * @property ?Carbon $clock_out_at
 * @property ?int $worked_minutes
 * @property int $suggested_overtime_minutes
 * @property int $overtime_minutes
 * @property ?string $leave_request_id
 * @property string $source
 * @property ?string $note
 * @property ?string $marked_by
 */
#[Fillable([
    'organization_id', 'branch_id', 'employee_id', 'date', 'status', 'clock_in_at', 'clock_out_at', 'worked_minutes',
    'suggested_overtime_minutes', 'overtime_minutes', 'leave_request_id', 'source', 'note', 'marked_by',
])]
class AttendanceDay extends Model
{
    use BelongsToOrganization, HasUuids;

    public const STATUSES = ['present', 'absent', 'late', 'half_day', 'leave', 'holiday', 'weekly_off'];

    protected $attributes = [
        'suggested_overtime_minutes' => 0,
        'overtime_minutes' => 0,
    ];

    protected function casts(): array
    {
        return [
            'date' => 'date',
            'clock_in_at' => 'datetime',
            'clock_out_at' => 'datetime',
            'worked_minutes' => 'integer',
            'suggested_overtime_minutes' => 'integer',
            'overtime_minutes' => 'integer',
        ];
    }
}
