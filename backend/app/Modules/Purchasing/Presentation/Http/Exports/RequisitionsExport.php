<?php

namespace App\Modules\Purchasing\Presentation\Http\Exports;

use App\Modules\Shared\Application\Export\ExportColumn;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * GET /purchasing/requisitions?export=xlsx|pdf (SC2)
 */
class RequisitionsExport extends PurchasingListExport
{
    public function name(): string
    {
        return 'purchase-requisitions';
    }

    public function title(): string
    {
        return 'Purchase requisitions';
    }

    /** The estimated total only for holders of `products.view_cost` (AC0). */
    public function columns(): array
    {
        return array_values(array_filter([
            ExportColumn::text('number', 'Requisition'),
            ExportColumn::dateTime('created_at', 'Created'),
            ExportColumn::text('store.name', 'Store'),
            ExportColumn::text('requested_by.name', 'Requested by'),
            ExportColumn::date('needed_by', 'Needed by'),
            ExportColumn::number('line_count', 'Lines'),
            Gate::allows('products.view_cost') ? ExportColumn::money('estimated_total', 'Estimated total') : null,
            ExportColumn::status('approval_level', 'Approval level'),
            ExportColumn::text('approved_by.name', 'Approved by'),
            ExportColumn::status('status', 'Status'),
        ]));
    }

    public function filters(Request $request): array
    {
        return $this->summary($request)
            ->value('status', 'Status')
            ->value('approval_level', 'Approval level')
            ->flag('mine', 'My requisitions only')
            ->all();
    }
}
