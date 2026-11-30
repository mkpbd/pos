<?php

namespace App\Modules\Purchasing\Presentation\Http\Exports;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Shared\Application\Export\ExportColumn;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Illuminate\Http\Request;

/**
 * GET /purchasing/expected-deliveries?export=xlsx|pdf|csv (SC5)
 */
class ExpectedDeliveriesExport extends PurchasingListExport
{
    public function __construct(TenantContext $tenant, SupplierDirectory $suppliers, private readonly BranchDirectory $branches)
    {
        parent::__construct($tenant, $suppliers);
    }

    public function name(): string
    {
        return 'expected-deliveries';
    }

    public function title(): string
    {
        return 'Expected deliveries';
    }

    public function columns(): array
    {
        return [
            ExportColumn::text('number', 'Order'),
            ExportColumn::text('supplier.name', 'Supplier'),
            ExportColumn::text('branch.name', 'Branch'),
            ExportColumn::date('order_date', 'Order date'),
            ExportColumn::date('expected_date', 'Expected'),
            ExportColumn::date('original_expected_date', 'Originally'),
            ExportColumn::number('days_late', 'Days late'),
            ExportColumn::number('open_lines', 'Open lines'),
            ExportColumn::quantity('open_quantity', 'Open quantity'),
            ExportColumn::money('open_value', 'Open value'),
            ExportColumn::dateTime('last_follow_up.created_at', 'Last follow-up'),
            ExportColumn::text('last_follow_up.note', 'Follow-up note'),
            ExportColumn::text('last_follow_up.by.name', 'By'),
            ExportColumn::number('reminder_count', 'Reminders'),
            ExportColumn::status('status', 'Status'),
        ];
    }

    public function filters(Request $request): array
    {
        return $this->summary($request)
            ->value('view', 'View')
            ->lookup('branch_id', 'Branch', fn (string $id) => $this->branches->summaries($this->tenant->requireOrganization(), [$id])[0]['name'] ?? null)
            ->all();
    }
}
