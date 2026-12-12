<?php

namespace App\Modules\Hr\Application\Queries;

use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Sales\Application\Contracts\StaffSales;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;

/**
 * HR3c: what each employee of a branch earned in sales commission for a month — their percent
 * of the net till sales (sales net of tax and discounts, minus completed returns of the month)
 * attributed to their sign-in user by the Sales module. Only employees with a commission percent
 * and a linked user take part; a month in the organization's timezone.
 */
class SalesCommission
{
    public function __construct(
        private readonly StaffSales $sales,
        private readonly OrganizationDate $dates,
    ) {}

    /**
     * @param  ?list<string>  $employeeIds  limit to these employees (else every employed one of the branch)
     * @return array<string, array{employee_id: string, code: string, name: string, user_id: string, percent: string, sale_count: int, sales: string, returns: string, net: string, commission: string}> by employee id, by name
     */
    public function forMonth(string $organizationId, string $branchId, string $month, ?array $employeeIds = null): array
    {
        $employees = Employee::query()
            ->where('organization_id', $organizationId)
            ->where('branch_id', $branchId)
            ->whereNotNull('user_id')
            ->where('commission_percent', '>', 0)
            ->when($employeeIds !== null, fn ($q) => $q->whereKey($employeeIds), fn ($q) => $q->whereIn('status', ['active', 'on_leave']))
            ->orderBy('name')->orderBy('code')
            ->get(['id', 'code', 'name', 'user_id', 'commission_percent']);
        if ($employees->isEmpty()) {
            return [];
        }
        $from = CarbonImmutable::createFromFormat('Y-m-d', $month.'-01', $this->dates->timezone())->startOfDay();
        $figures = $this->sales->netByUser($organizationId, $employees->pluck('user_id')->unique()->values()->all(), $from->utc(), $from->addMonth()->utc());

        $rows = [];
        foreach ($employees as $employee) {
            $sold = $figures[$employee->user_id] ?? ['sales' => '0.00', 'sale_count' => 0, 'returns' => '0.00'];
            $rows[$employee->id] = self::row($employee, $sold);
        }

        return $rows;
    }

    /**
     * @param  array{sales: string, sale_count: int, returns: string}  $sold
     * @return array{employee_id: string, code: string, name: string, user_id: string, percent: string, sale_count: int, sales: string, returns: string, net: string, commission: string}
     */
    public static function row(Employee $employee, array $sold): array
    {
        $percent = Decimal::round((string) $employee->commission_percent, 2);
        $net = Decimal::sub($sold['sales'], $sold['returns'], 2);
        // Returns above the month's sales earn nothing (never a negative commission).
        $commission = Decimal::compare($net, '0') <= 0 ? '0.00' : Decimal::div(Decimal::mul($net, $percent, 4), '100', 2);

        return [
            'employee_id' => $employee->id,
            'code' => $employee->code,
            'name' => $employee->name,
            'user_id' => $employee->user_id,
            'percent' => $percent,
            'sale_count' => $sold['sale_count'],
            'sales' => $sold['sales'],
            'returns' => $sold['returns'],
            'net' => $net,
            'commission' => $commission,
        ];
    }
}
