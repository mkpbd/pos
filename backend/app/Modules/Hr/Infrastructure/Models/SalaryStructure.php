<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * HR2: an employee's salary from a date (history; the latest effective_from on or before a day
 * is in force). gross = basic + house rent + medical + conveyance + other allowance.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $employee_id
 * @property Carbon $effective_from
 * @property string $basic
 * @property string $house_rent
 * @property string $medical
 * @property string $conveyance
 * @property string $other_allowance
 * @property string $tds_monthly
 * @property bool $pf_enabled
 * @property ?string $notes
 * @property ?string $created_by
 * @property Carbon $created_at
 */
#[Fillable(['organization_id', 'employee_id', 'effective_from', 'basic', 'house_rent', 'medical', 'conveyance', 'other_allowance', 'tds_monthly', 'pf_enabled', 'notes', 'created_by'])]
class SalaryStructure extends Model
{
    use BelongsToOrganization, HasUuids;

    public const AMOUNTS = ['basic', 'house_rent', 'medical', 'conveyance', 'other_allowance'];

    protected function casts(): array
    {
        return [
            'effective_from' => 'date',
            'basic' => 'decimal:2',
            'house_rent' => 'decimal:2',
            'medical' => 'decimal:2',
            'conveyance' => 'decimal:2',
            'other_allowance' => 'decimal:2',
            'tds_monthly' => 'decimal:2',
            'pf_enabled' => 'boolean',
        ];
    }

    public function gross(): string
    {
        return array_reduce(self::AMOUNTS, fn (string $sum, string $key) => Decimal::add($sum, (string) $this->{$key}, 2), '0.00');
    }

    /**
     * The structure of each employee in force on $date (Y-m-d), keyed by employee id.
     *
     * @param  list<string>  $employeeIds
     * @return array<string, self>
     */
    public static function inForce(array $employeeIds, string $date): array
    {
        if ($employeeIds === []) {
            return [];
        }

        return self::query()->whereIn('employee_id', $employeeIds)->where('effective_from', '<=', $date)
            ->orderBy('employee_id')->orderByDesc('effective_from')
            ->get()->unique('employee_id')->keyBy('employee_id')->all();
    }
}
