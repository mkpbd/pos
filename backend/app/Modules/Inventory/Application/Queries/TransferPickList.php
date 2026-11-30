<?php

namespace App\Modules\Inventory\Application\Queries;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Inventory\Application\Contracts\BatchDirectory;
use App\Modules\Inventory\Application\Services\LocationHomes;
use App\Modules\Inventory\Infrastructure\Models\StockTransfer;
use App\Modules\Inventory\Infrastructure\Models\StockTransferLine;
use App\Modules\Products\Application\Contracts\ProductDirectory;

/**
 * SC7: what to pick for a stock transfer in the source store — every line with its batch, in
 * the source store's walking order (primary location `sort_order`, code, product name; lines
 * without a location last, "No location").
 */
class TransferPickList
{
    public function __construct(
        private readonly ProductDirectory $products,
        private readonly BatchDirectory $batches,
        private readonly LocationHomes $locations,
        private readonly BranchDirectory $branches,
    ) {}

    /**
     * @return array{transfer: array<string, mixed>, from_store: ?array<string, mixed>, to_store: ?array<string, mixed>, lines: list<array<string, mixed>>}
     */
    public function __invoke(StockTransfer $transfer): array
    {
        $organizationId = $transfer->organization_id;
        $lines = $transfer->lines()->get();
        $variantIds = $lines->pluck('variant_id')->unique()->values()->all();
        $variants = $this->products->variants($organizationId, $variantIds);
        $barcodes = $this->products->primaryBarcodes($organizationId, $variantIds);
        $batches = $this->batches->summaries($organizationId, $lines->pluck('batch_id')->filter()->unique()->values()->all());
        $homes = $this->locations->forStore($transfer->from_store_id, $variantIds);
        $stores = $this->branches->storeSummaries($organizationId, [$transfer->from_store_id, $transfer->to_store_id]);
        $store = fn (string $id) => isset($stores[$id]) ? ['id' => $id, 'name' => $stores[$id]['name'], 'branch_name' => $stores[$id]['branch_name']] : null;

        $rows = $lines->map(function (StockTransferLine $line) use ($variants, $barcodes, $batches, $homes) {
            $variant = $variants[$line->variant_id] ?? null;
            $primary = $homes[$line->variant_id]['primary'] ?? null;

            return [
                'location' => $primary['code'] ?? null,
                'location_label' => $primary['code'] ?? 'No location',
                'overflow_locations' => array_column($homes[$line->variant_id]['overflow'] ?? [], 'code'),
                'variant_id' => $line->variant_id,
                'product_name' => $variant['product_name'] ?? '',
                'variant_name' => $variant['variant_name'] ?? null,
                'sku' => $variant['sku'] ?? '',
                'barcode' => $barcodes[$line->variant_id] ?? null,
                'unit' => $variant['unit_code'] ?? null,
                'batch' => $line->batch_id === null ? null : ($batches[$line->batch_id] ?? null),
                'quantity' => $line->quantity,
            ];
        })->values()->all();
        // Walking order, then product name, then earliest expiry / batch.
        $tie = fn (array $l) => [mb_strtolower(trim($l['product_name'].' '.($l['variant_name'] ?? ''))), $l['batch']['expires_on'] ?? '9999-12-31', $l['batch']['batch_number'] ?? ''];
        usort($rows, fn (array $a, array $b) => LocationHomes::compare($homes[$a['variant_id']]['primary'] ?? null, $homes[$b['variant_id']]['primary'] ?? null) ?: $tie($a) <=> $tie($b));

        return [
            'transfer' => ['id' => $transfer->id, 'number' => $transfer->number, 'status' => $transfer->status->value, 'note' => $transfer->note],
            'from_store' => $store($transfer->from_store_id),
            'to_store' => $store($transfer->to_store_id),
            'lines' => $rows,
        ];
    }
}
