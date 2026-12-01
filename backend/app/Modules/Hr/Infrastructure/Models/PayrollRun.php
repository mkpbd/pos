<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * HR2: a monthly salary run or a festival bonus run of one branch (PAY-000001):
 * draft → approved (posted to the books) → paid (every line fully paid); or cancelled.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $branch_id
 * @property string $number
 * @property string $kind
 * @property string $period
 * @property ?string $festival_name
 * @property ?string $bonus_percent
 * @property string $status
 * @property string $total_gross
 * @property string $total_deductions
 * @property string $total_net
 * @property string $total_paid
 * @property ?string $prepared_by
 * @property ?string $approved_by
 * @property ?Carbon $approved_at
 * @property ?string $cancelled_by
 * @property ?Carbon $cancelled_at
 * @property ?string $notes
 * @property Carbon $created_at
 */
#[Fillable(['organization_id', 'branch_id', 'number', 'kind', 'period', 'festival_name', 'bonus_percent', 'status', 'total_gross', 'total_deductions', 'total_net', 'total_paid', 'prepared_by', 'approved_by', 'approved_at', 'cancelled_by', 'cancelled_at', 'notes'])]
class PayrollRun extends Model
{
    use BelongsToOrganization, HasUuids;

    public const KINDS = ['salary', 'bonus'];

    public const STATUSES = ['draft', 'approved', 'paid', 'cancelled'];

    protected $attributes = ['status' => 'draft'];

    protected function casts(): array
    {
        return [
            'bonus_percent' => 'decimal:2',
            'total_gross' => 'decimal:2',
            'total_deductions' => 'decimal:2',
            'total_net' => 'decimal:2',
            'total_paid' => 'decimal:2',
            'approved_at' => 'datetime',
            'cancelled_at' => 'datetime',
        ];
    }

    /** @return HasMany<PayrollLine, $this> */
    public function lines(): HasMany
    {
        return $this->hasMany(PayrollLine::class);
    }

    /** The period's last day (Y-m-d). */
    public function periodEnd(): string
    {
        return CarbonImmutable::createFromFormat('!Y-m', $this->period)->endOfMonth()->toDateString();
    }
}
