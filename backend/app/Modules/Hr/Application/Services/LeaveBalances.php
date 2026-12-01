<?php

namespace App\Modules\Hr\Application\Services;

use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\LeaveType;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Leave balances per employee and leave type for a calendar year (requests count in the year
 * they start):
 * - entitled: days_per_year (fixed) or, for earned leave, 1 day per `earned_leave_days_per` days
 *   worked (present, late or half day) so far that year; NULL for types without a limit;
 * - carried_forward: what was left of earlier years since joining, capped by carry_forward_max;
 * - taken (approved), pending, remaining = entitled + carried forward − taken.
 */
class LeaveBalances
{
    public function __construct(private readonly HrSettings $settings) {}

    /**
     * @param  Collection<int, Employee>  $employees
     * @return array<string, list<array{leave_type: array{id: string, name: string, code: string, paid: bool}, limited: bool, entitled: ?string, carried_forward: ?string, taken: string, pending: string, remaining: ?string}>>
     */
    public function forEmployees(string $organizationId, Collection $employees, int $year): array
    {
        if ($employees->isEmpty()) {
            return [];
        }
        $per = $this->settings->get($organizationId)['earned_leave_days_per'];
        $types = LeaveType::query()->where('organization_id', $organizationId)->orderBy('name')->get();
        $ids = $employees->pluck('id')->all();
        $until = ($year + 1).'-01-01';

        $requests = [];
        DB::table('leave_requests')->where('organization_id', $organizationId)->whereIn('employee_id', $ids)
            ->whereIn('status', ['approved', 'pending'])->where('starts_on', '<', $until)
            ->selectRaw('employee_id, leave_type_id, status, EXTRACT(YEAR FROM starts_on)::int AS year, SUM(days) AS days')
            ->groupBy('employee_id', 'leave_type_id', 'status', 'year')->get()
            ->each(function ($row) use (&$requests) {
                $requests[$row->employee_id][$row->leave_type_id][(int) $row->year][$row->status] = Decimal::round((string) $row->days, 1);
            });

        $worked = [];
        DB::table('attendance_days')->where('organization_id', $organizationId)->whereIn('employee_id', $ids)
            ->whereIn('status', ['present', 'late', 'half_day'])->where('date', '<', $until)
            ->selectRaw('employee_id, EXTRACT(YEAR FROM date)::int AS year, COUNT(*) AS days')
            ->groupBy('employee_id', 'year')->get()
            ->each(function ($row) use (&$worked) {
                $worked[$row->employee_id][(int) $row->year] = (int) $row->days;
            });

        $balances = [];
        foreach ($employees as $employee) {
            $firstYear = min($year, (int) $employee->joined_on->format('Y'));
            $rows = [];
            foreach ($types as $type) {
                $used = $requests[$employee->id][$type->id] ?? [];
                $entitled = fn (int $y) => $type->accrual === 'earned'
                    ? (string) intdiv($worked[$employee->id][$y] ?? 0, max(1, $per))
                    : $type->days_per_year;
                $carried = '0.0';
                for ($y = $firstYear; $y < $year && $type->isLimited() && $type->carry_forward_max !== null; $y++) {
                    $left = Decimal::sub(Decimal::add((string) $entitled($y), $carried, 1), $used[$y]['approved'] ?? '0', 1);
                    $carried = Decimal::min((string) $type->carry_forward_max, Decimal::max('0.0', $left));
                }
                $taken = $used[$year]['approved'] ?? '0.0';
                $pending = $used[$year]['pending'] ?? '0.0';
                if (! $type->is_active && Decimal::isZero($taken) && Decimal::isZero($pending)) {
                    continue;
                }
                $limited = $type->isLimited();
                $yearEntitled = $limited ? Decimal::round((string) $entitled($year), 1) : null;
                $rows[] = [
                    'leave_type' => ['id' => $type->id, 'name' => $type->name, 'code' => $type->code, 'paid' => $type->paid],
                    'limited' => $limited,
                    'entitled' => $yearEntitled,
                    'carried_forward' => $limited ? Decimal::round($carried, 1) : null,
                    'taken' => Decimal::round($taken, 1),
                    'pending' => Decimal::round($pending, 1),
                    'remaining' => $limited ? Decimal::sub(Decimal::add((string) $yearEntitled, $carried, 1), $taken, 1) : null,
                ];
            }
            $balances[$employee->id] = $rows;
        }

        return $balances;
    }

    /**
     * Days still available to request (remaining − pending), or NULL when the type has no limit.
     */
    public function available(string $organizationId, Employee $employee, LeaveType $type, int $year, ?string $exceptPending = null): ?string
    {
        $row = collect($this->forEmployees($organizationId, collect([$employee]), $year)[$employee->id] ?? [])
            ->firstWhere('leave_type.id', $type->id);
        if ($row === null || ! $row['limited']) {
            return null;
        }
        $pending = $row['pending'];
        if ($exceptPending !== null) {
            $pending = Decimal::max('0.0', Decimal::sub($pending, $exceptPending, 1));
        }

        return Decimal::sub((string) $row['remaining'], $pending, 1);
    }
}
