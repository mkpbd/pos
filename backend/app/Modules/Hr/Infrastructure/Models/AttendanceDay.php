<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One employee's attendance on one day (unique per employee and date).
 *
 * @property string $id
 * @property string $branch_id
 * @property string $employee_id
 * @property Carbon $date
 * @property string $status
 * @property ?string $shift_id
 * @property ?Carbon $clock_in_at
 * @property ?Carbon $clock_out_at
 * @property ?int $worked_minutes
 * @property int $late_minutes
 * @property int $early_minutes
 * @property int $suggested_overtime_minutes
 * @property int $overtime_minutes
 * @property ?string $leave_request_id
 * @property string $source
 * @property ?string $note
 * @property ?string $marked_by
 * @property ?Carbon $corrected_at
 * @property ?string $corrected_by
 * @property-read ?Shift $shift
 */
#[Fillable([
    'organization_id', 'branch_id', 'employee_id', 'date', 'status', 'shift_id', 'clock_in_at', 'clock_out_at', 'worked_minutes',
    'late_minutes', 'early_minutes', 'suggested_overtime_minutes', 'overtime_minutes', 'leave_request_id', 'source', 'note', 'marked_by',
    'corrected_at', 'corrected_by',
])]
class AttendanceDay extends Model
{
    use BelongsToOrganization, HasUuids;

    public const STATUSES = ['present', 'absent', 'late', 'half_day', 'leave', 'holiday', 'weekly_off'];

    protected $attributes = [
        'late_minutes' => 0,
        'early_minutes' => 0,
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
            'late_minutes' => 'integer',
            'early_minutes' => 'integer',
            'suggested_overtime_minutes' => 'integer',
            'overtime_minutes' => 'integer',
            'corrected_at' => 'datetime',
        ];
    }

    /** HR3b: the shift the day was judged by (NULL = the usual hours). @return BelongsTo<Shift, $this> */
    public function shift(): BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }
}
