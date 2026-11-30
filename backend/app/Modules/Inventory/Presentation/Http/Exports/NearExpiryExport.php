<?php

namespace App\Modules\Inventory\Presentation\Http\Exports;

use App\Modules\Shared\Application\Export\ExportColumn;
use Illuminate\Http\Request;

/**
 * GET /inventory/near-expiry?export=xlsx|pdf (SC6) — batches expiring soon or expired, soonest first.
 */
class NearExpiryExport extends InventoryListExport
{
    public function name(): string
    {
        return 'near-expiry';
    }

    public function title(): string
    {
        return 'Near expiry';
    }

    public function columns(): array
    {
        return [
            ...self::productColumns(),
            ExportColumn::text('batch.batch_number', 'Batch'),
            ExportColumn::date('batch.expires_on', 'Expires'),
            ExportColumn::number('days_left', 'Days left'),
            ExportColumn::text('store.name', 'Store'),
            ExportColumn::quantity('quantity', 'Quantity'),
            ExportColumn::money('value', 'Value at cost'),
            ExportColumn::text('supplier.name', 'Last supplier'),
        ];
    }

    public function filters(Request $request): array
    {
        return $this->summary($request)
            ->value('days', 'Expiring within', fn (string $days) => $days.' days')
            ->all();
    }
}
