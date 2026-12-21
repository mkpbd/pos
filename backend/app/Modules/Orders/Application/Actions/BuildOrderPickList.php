<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Inventory\Application\Contracts\BatchDirectory;
use App\Modules\Inventory\Application\Services\LocationHomes;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderLine;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;

/**
 * SC7: one pick list for many web orders of one fulfilment store. Generated, never stored.
 *
 * Lines are aggregated across the orders by variant and the batch each order took
 * (`order_line_stock`), with the per-order quantities, in walking order: the store's primary
 * location (`sort_order`, then code), then the product name; lines without a location come
 * last. A second section lists each order (number, customer, item count) for packing.
 * Optionally moves the confirmed orders to processing through {@see OrderWorkflow::process()}
 * (all or none, each audited as usual). Audited `orders.pick_list_printed`.
 */
class BuildOrderPickList
{
    public const MAX_ORDERS = 100;

    public function __construct(
        private readonly OrderWorkflow $workflow,
        private readonly ProductDirectory $products,
        private readonly BatchDirectory $batches,
        private readonly LocationHomes $locations,
        private readonly BranchDirectory $branches,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  list<string>  $orderIds
     * @param  list<string>|null  $branchIds  WS-01: the caller's branches (null = all); other orders count as unknown
     * @return array<string, mixed>
     *
     * @throws ModelNotFoundException an id that is not an order of this organization
     * @throws BusinessRuleViolation PICK_LIST_INVALID_STATUS | PICK_LIST_MIXED_STORES (details.numbers)
     */
    public function __invoke(string $organizationId, array $orderIds, ?string $storeId, bool $markProcessing, string $actorId, ?array $branchIds = null): array
    {
        $ids = array_values(array_unique($orderIds));
        $orders = Order::query()->inBranches($branchIds)->whereIn('id', $ids)->get()->keyBy('id');
        if ($orders->count() !== count($ids)) {
            throw (new ModelNotFoundException)->setModel(Order::class);
        }
        /** @var list<Order> $ordered */
        $ordered = array_map(fn (string $id) => $orders[$id], $ids);

        $pickable = [OrderStatus::Confirmed, OrderStatus::Processing];
        $wrongStatus = array_values(array_filter($ordered, fn (Order $o) => ! in_array($o->status, $pickable, true)));
        if ($wrongStatus !== []) {
            $numbers = array_map(fn (Order $o) => $o->number, $wrongStatus);
            throw new BusinessRuleViolation('PICK_LIST_INVALID_STATUS', 'Only confirmed or processing orders can be picked: '.implode(', ', $numbers).'.', ['numbers' => $numbers]);
        }
        $storeId ??= $ordered[0]->store_id;
        $otherStore = array_values(array_filter($ordered, fn (Order $o) => $o->store_id !== $storeId));
        if ($otherStore !== []) {
            $numbers = array_map(fn (Order $o) => $o->number, $otherStore);
            throw new BusinessRuleViolation('PICK_LIST_MIXED_STORES', 'These orders are fulfilled from another store: '.implode(', ', $numbers).'.', ['numbers' => $numbers]);
        }

        $marked = [];
        if ($markProcessing) {
            DB::transaction(function () use ($ordered, $actorId, &$marked) {
                foreach ($ordered as $order) {
                    if ($order->status === OrderStatus::Confirmed) {
                        $this->workflow->process($order, $actorId);
                        $marked[] = $order->number;
                    }
                }
            });
        }

        $numbers = array_map(fn (Order $o) => $o->number, $ordered);
        $this->audit->record('orders.pick_list_printed', null, [], [
            'numbers' => $numbers,
            'store_id' => $storeId,
            'marked_processing' => $marked,
        ]);

        // Reload after marking: statuses and lines as they are now.
        $fresh = Order::query()->whereIn('id', $ids)->with('lines.stock')->get()->keyBy('id');

        return $this->present($organizationId, $storeId, array_map(fn (string $id) => $fresh[$id], $ids), $marked);
    }

    /**
     * @param  list<Order>  $orders
     * @param  list<string>  $marked
     * @return array<string, mixed>
     */
    private function present(string $organizationId, string $storeId, array $orders, array $marked): array
    {
        /** @var array<string, array{variant_id: string, batch_id: ?string, product_name: string, variant_name: ?string, sku: string, quantity: string, orders: array<string, array{order_id: string, number: string, quantity: string}>}> $groups */
        $groups = [];
        $summaries = [];
        foreach ($orders as $order) {
            $itemCount = '0';
            foreach ($order->lines->sortBy('position') as $line) {
                /** @var OrderLine $line */
                $itemCount = Decimal::add($itemCount, (string) $line->quantity, 3);
                // What the order took per batch; lines without stock rows (untracked stock) as a whole.
                $takes = $line->stock->isEmpty()
                    ? [[null, (string) $line->quantity]]
                    : $line->stock->map(fn ($s) => [$s->batch_id, (string) $s->quantity])->all();
                foreach ($takes as [$batchId, $quantity]) {
                    $key = $line->variant_id.'|'.($batchId ?? '');
                    $groups[$key] ??= [
                        'variant_id' => $line->variant_id, 'batch_id' => $batchId, 'product_name' => $line->product_name,
                        'variant_name' => $line->variant_name, 'sku' => $line->sku, 'quantity' => '0', 'orders' => [],
                    ];
                    $groups[$key]['quantity'] = Decimal::add($groups[$key]['quantity'], $quantity, 3);
                    $previous = $groups[$key]['orders'][$order->id]['quantity'] ?? '0';
                    $groups[$key]['orders'][$order->id] = ['order_id' => $order->id, 'number' => $order->number, 'quantity' => Decimal::add($previous, $quantity, 3)];
                }
            }
            $summaries[] = [
                'id' => $order->id,
                'number' => $order->number,
                'status' => $order->status->value,
                'customer_name' => $order->contact_name,
                'item_count' => self::quantity($itemCount),
                'line_count' => $order->lines->count(),
            ];
        }

        $variantIds = array_values(array_unique(array_column($groups, 'variant_id')));
        $homes = $this->locations->forStore($storeId, $variantIds);
        $barcodes = $this->products->primaryBarcodes($organizationId, $variantIds);
        $batches = $this->batches->summaries($organizationId, array_values(array_filter(array_column($groups, 'batch_id'))));

        $lines = array_map(function (array $g) use ($homes, $barcodes, $batches) {
            $primary = $homes[$g['variant_id']]['primary'] ?? null;

            return [
                'location' => $primary['code'] ?? null,
                'location_label' => $primary['code'] ?? 'No location',
                'overflow_locations' => array_column($homes[$g['variant_id']]['overflow'] ?? [], 'code'),
                'variant_id' => $g['variant_id'],
                'product_name' => $g['product_name'],
                'variant_name' => $g['variant_name'],
                'sku' => $g['sku'],
                'barcode' => $barcodes[$g['variant_id']] ?? null,
                'batch' => $g['batch_id'] === null ? null : ($batches[$g['batch_id']] ?? null),
                'quantity' => self::quantity($g['quantity']),
                'orders' => array_values(array_map(fn (array $o) => array_merge($o, ['quantity' => self::quantity($o['quantity'])]), $g['orders'])),
            ];
        }, array_values($groups));
        usort($lines, fn (array $a, array $b) => self::walkingOrder($homes, $a, $b));

        $store = $this->branches->storeSummaries($organizationId, [$storeId])[$storeId] ?? null;

        return [
            'store' => $store === null ? ['id' => $storeId, 'name' => null, 'branch_name' => null]
                : ['id' => $storeId, 'name' => $store['name'], 'branch_name' => $store['branch_name']],
            'generated_at' => now()->toIso8601String(),
            'order_count' => count($orders),
            'marked_processing' => $marked,
            'lines' => $lines,
            'orders' => $summaries,
        ];
    }

    /**
     * The primary location's walking order, then product name, then earliest expiry / batch.
     *
     * @param  array<string, array{primary: ?array<string, mixed>, overflow: list<array<string, mixed>>}>  $homes
     * @param  array<string, mixed>  $a
     * @param  array<string, mixed>  $b
     */
    private static function walkingOrder(array $homes, array $a, array $b): int
    {
        $tie = fn (array $l) => [mb_strtolower(trim($l['product_name'].' '.($l['variant_name'] ?? ''))), $l['batch']['expires_on'] ?? '9999-12-31', $l['batch']['batch_number'] ?? ''];

        return LocationHomes::compare($homes[$a['variant_id']]['primary'] ?? null, $homes[$b['variant_id']]['primary'] ?? null) ?: $tie($a) <=> $tie($b);
    }

    private static function quantity(string $quantity): string
    {
        $value = Decimal::round($quantity, 3);

        return str_contains($value, '.') ? rtrim(rtrim($value, '0'), '.') : $value;
    }
}
