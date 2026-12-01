<?php

namespace App\Modules\Hr\Presentation\Http\Exports;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Infrastructure\Models\Department;
use App\Modules\Hr\Infrastructure\Models\Designation;
use App\Modules\Shared\Application\Export\ExportColumn;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Exports\FilterSummary;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExport;
use Illuminate\Http\Request;

/**
 * GET /hr/employees?export=xlsx|pdf|csv — the staff list (no NID / bank / wallet numbers).
 */
class EmployeesExport extends ListExport
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
    ) {}

    public function name(): string
    {
        return 'employees';
    }

    public function title(): string
    {
        return 'Employees';
    }

    public function columns(): array
    {
        return [
            ExportColumn::text('code', 'Code'),
            ExportColumn::text('name', 'Name'),
            ExportColumn::text('branch.name', 'Branch'),
            ExportColumn::text('department.name', 'Department'),
            ExportColumn::text('designation.name', 'Designation'),
            ExportColumn::text('phone', 'Phone'),
            ExportColumn::text('employment_type', 'Type'),
            ExportColumn::date('joined_on', 'Joined'),
            ExportColumn::text('status', 'Status'),
            ExportColumn::text('payment_method', 'Paid by'),
        ];
    }

    public function filters(Request $request): array
    {
        $org = $this->tenant->requireOrganization();

        return FilterSummary::of($request)
            ->search()
            ->lookup('branch_id', 'Branch', fn (string $id) => $this->branches->profile($id, $org)['name'] ?? null)
            ->lookup('department_id', 'Department', fn (string $id) => Department::query()->whereKey($id)->value('name'))
            ->lookup('designation_id', 'Designation', fn (string $id) => Designation::query()->whereKey($id)->value('name'))
            ->value('status', 'Status')
            ->all();
    }
}
