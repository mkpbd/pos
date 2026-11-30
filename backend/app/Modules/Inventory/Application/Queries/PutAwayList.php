<?php

namespace App\Modules\Inventory\Application\Queries;

use App\Modules\Inventory\Application\Contracts\BatchDirectory;
use App\Modules\Inventory\Application\Services\LocationHomes;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * SC7: where received goods go — the lines of a goods receipt or a received transfer with each
 * variant's primary and overflow locations in the receiving store, in walking order (location
 * sort order, then code, then product name); lines without a location last.
 */
class PutAwayList
{
    public function __construct(
        private readonly LocationHomes $homes,
        private readonly ProductDirectory $products,
        private readonly BatchDirectory $batches,
    ) {}

    /**
     * @param  list<array{variant_id: string, batch_id: ?string, quantity: string}>  $items  zero quantities are left out
     * @return list<array{variant: array<string, mixed>|null, batch: array{id: string, batch_number: string, expires_on: ?string}|null, quantity: string, location: array{id: string, code: string, name: ?string, zone: ?string, sort_order: int}|null, overflow: list<string>}>
     */
    public function lines(string $organizationId, string $storeId, array $items): array
    {
        $items = array_values(array_filter($items, fn (array $i) => Decimal::compare($i['quantity'], '0') > 0));
        $variantIds = array_values(array_unique(array_column($items, 'variant_id')));
        $variants = $this->products->variants($organizationId, $variantIds);
        $batches = $this->batches->summaries($organizationId, array_values(array_unique(array_filter(array_column($items, 'batch_id')))));
        $homes = $this->homes->forStore($storeId, $variantIds);

        $lines = array_map(function (array $item) use ($variants, $batches, $homes) {
            $variant = $variants[$item['variant_id']] ?? null;
            $home = $homes[$item['variant_id']] ?? null;

            return [
                'variant' => $variant === null ? null : [
                    'id' => $variant['variant_id'],
                    'product_name' => $variant['product_name'],
                    'variant_name' => $variant['variant_name'],
                    'sku' => $variant['sku'],
                    'unit_code' => $variant['unit_code'],
                ],
                'batch' => $item['batch_id'] === null ? null : ($batches[$item['batch_id']] ?? null),
                'quantity' => Decimal::round($item['quantity'], 3),
                'location' => $home['primary'] ?? null,
                'overflow' => array_column($home['overflow'] ?? [], 'code'),
            ];
        }, $items);

        $name = fn (array $l) => mb_strtolower(($l['variant']['product_name'] ?? '').' '.($l['variant']['variant_name'] ?? ''));
        usort($lines, fn (array $a, array $b) => LocationHomes::compare($a['location'], $b['location'])
            ?: strcmp($name($a), $name($b))
            ?: strcmp((string) ($a['batch']['expires_on'] ?? '9999'), (string) ($b['batch']['expires_on'] ?? '9999')));

        return $lines;
    }
}
