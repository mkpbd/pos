<?php

namespace App\Modules\Purchasing\Presentation\Http\Exports;

use App\Modules\Shared\Application\Export\ExportColumn;
use Illuminate\Http\Request;

/**
 * GET /purchasing/supplier-bills?export=xlsx|csv|pdf (SC4a)
 */
class SupplierBillsExport extends PurchasingListExport
{
    public function name(): string
    {
        return 'supplier-bills';
    }

    public function title(): string
    {
        return 'Supplier bills';
    }

    public function columns(): array
    {
        return [
            ExportColumn::text('supplier.name', 'Supplier'),
            ExportColumn::text('number', 'Bill'),
            ExportColumn::status('type', 'Type'),
            ExportColumn::text('reference', 'Reference'),
            ExportColumn::date('date', 'Date'),
            ExportColumn::date('due_date', 'Due date'),
            ExportColumn::number('days_overdue', 'Days overdue'),
            ExportColumn::money('amount', 'Amount'),
            ExportColumn::money('paid', 'Paid'),
            ExportColumn::money('open', 'Open'),
            ExportColumn::status('status', 'Status'),
        ];
    }

    public function filters(Request $request): array
    {
        return $this->summary($request)
            ->value('status', 'Status', fn (string $v) => ['open' => 'Open', 'paid' => 'Paid', 'all' => 'All'][$v] ?? $v)
            ->value('due', 'Due', fn (string $v) => ['overdue' => 'Overdue', 'this_week' => 'Due this week', 'all' => 'All'][$v] ?? $v)
            ->all();
    }
}
