<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Closure;

/**
 * WO1: Cancel and "Back to pending" for many orders, like ProcessOrdersInBulk: each order on
 * its own (own transaction and lock, the usual history and audit), so one that cannot change
 * never blocks the others. Never all-or-nothing: the result lists every order. A paid order is
 * not cancelled here (ORDER_PAID): its refund is chosen on the order's page.
 */
class ChangeOrdersInBulk
{
    public function __construct(private readonly OrderWorkflow $workflow, private readonly CancelOrder $cancel) {}

    /**
     * @param  list<string>  $orderIds
     * @param  list<string>|null  $branchIds  the caller's branches (null = all); other orders count as unknown
     * @return list<array{id: string, number: ?string, ok: bool, error_code?: string, message?: string}>
     */
    public function cancel(array $orderIds, string $reason, string $actorId, ?array $branchIds = null): array
    {
        return $this->each($orderIds, $branchIds, fn (Order $order) => ($this->cancel)($order, $reason, $actorId));
    }

    /**
     * @param  list<string>  $orderIds
     * @param  list<string>|null  $branchIds
     * @return list<array{id: string, number: ?string, ok: bool, error_code?: string, message?: string}>
     */
    public function backToPending(array $orderIds, string $reason, string $actorId, ?array $branchIds = null): array
    {
        return $this->each($orderIds, $branchIds, fn (Order $order) => $this->workflow->backToPending($order, $reason, $actorId));
    }

    /**
     * @param  list<string>  $orderIds
     * @param  list<string>|null  $branchIds
     * @param  Closure(Order): mixed  $change
     * @return list<array{id: string, number: ?string, ok: bool, error_code?: string, message?: string}>
     */
    private function each(array $orderIds, ?array $branchIds, Closure $change): array
    {
        $ids = array_values(array_unique($orderIds));
        $orders = Order::query()->inBranches($branchIds)->whereIn('id', $ids)->get()->keyBy('id');
        $results = [];

        foreach ($ids as $id) {
            /** @var Order|null $order */
            $order = $orders->get($id);
            if ($order === null) {
                $results[] = ['id' => $id, 'number' => null, 'ok' => false, 'error_code' => 'NOT_FOUND', 'message' => 'Order not found.'];

                continue;
            }
            try {
                $change($order);
                $results[] = ['id' => $id, 'number' => $order->number, 'ok' => true];
            } catch (BusinessRuleViolation $e) {
                $results[] = ['id' => $id, 'number' => $order->number, 'ok' => false, 'error_code' => $e->errorCode, 'message' => $e->getMessage()];
            }
        }

        return $results;
    }
}
