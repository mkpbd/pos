<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Hr\Application\Queries\SalesCommission;
use App\Modules\Hr\Presentation\Http\Support\PayrollPresenter;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * HR3c: the sales commission of a branch's staff for a month (payroll.view).
 */
class CommissionController
{
    public function __construct(private readonly TenantContext $tenant, private readonly PayrollPresenter $presenter) {}

    /**
     * Sales commission for a month
     *
     * Every employed staff member of the branch with a commission percent and a linked user:
     * `[{employee_id, code, name, user_id, percent, sale_count, sales, returns, net, commission}]`
     * by name; `meta.totals` {sales, returns, net, commission}. The same figures a salary run of
     * the month pays (PreparePayrollRun).
     */
    public function index(Request $request, SalesCommission $commission): JsonResponse
    {
        $data = $request->validate([
            'branch_id' => ['required', 'uuid'],
            'month' => ['required', 'date_format:Y-m'],
        ]);
        /** @var TenantUser $user */
        $user = $request->user();
        $this->presenter->assertVisible($user, $data['branch_id']);
        $rows = array_values($commission->forMonth($this->tenant->requireOrganization(), $data['branch_id'], $data['month']));
        $totals = ['sales' => '0.00', 'returns' => '0.00', 'net' => '0.00', 'commission' => '0.00'];
        foreach ($rows as $row) {
            foreach ($totals as $key => $sum) {
                $totals[$key] = Decimal::add($sum, $row[$key], 2);
            }
        }

        return ApiResponse::success($rows, meta: ['totals' => $totals]);
    }
}
