<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * HR3a: an employee's duty on one day — `shift` (with the shift) or `off`. One per employee and
 * day; no entry = the HR settings apply (work start, hours, weekly off days).
 *
 * @property string $id
 * @property string $organization_id
 * @property string $branch_id
 * @property string $employee_id
 * @property Carbon $date
 * @property string $kind shift|off
 * @property ?string $shift_id
 * @property ?string $note
 * @property-read ?Shift $shift
 */
#[Fillable(['organization_id', 'branch_id', 'employee_id', 'date', 'kind', 'shift_id', 'note'])]
class RosterEntry extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    public const KINDS = ['shift', 'off'];

    protected $table = 'duty_roster_entries';

    protected function casts(): array
    {
        return ['date' => 'date'];
    }

    /** @return BelongsTo<Shift, $this> */
    public function shift(): BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }
}
