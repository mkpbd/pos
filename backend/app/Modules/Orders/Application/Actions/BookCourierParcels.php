<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shipping\Application\Contracts\CourierDirectory;
use App\Modules\Shipping\Application\Contracts\CourierGateway;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;
use Throwable;

/**
 * SHIP1 pickup request: books processing delivery orders with an API-linked courier
 * (Steadfast) and ships each one (OrderWorkflow::ship: shipped, shipment with the courier's
 * tracking code, consignment id and the COD amount, the usual SMS / e-mail).
 *
 * Each order on its own, never all-or-nothing. The courier is called outside any database
 * transaction or row lock; a short cache lock per order keeps two staff members from booking
 * the same order twice, and the status is checked again under the order's row lock by ship().
 * If the courier booked the parcel but the order changed meanwhile (e.g. it was cancelled),
 * the result is `BOOKED_NOT_SHIPPED` with the consignment id, so staff can cancel it with the
 * courier.
 */
class BookCourierParcels
{
    private const LOCK_SECONDS = 60;

    public function __construct(
        private readonly OrderWorkflow $workflow,
        private readonly CourierGateway $gateway,
        private readonly CourierDirectory $couriers,
    ) {}

    /**
     * One order (the order page): the order with its new shipment, or the error.
     *
     * @throws BusinessRuleViolation
     */
    public function one(Order $order, string $courierId, ?string $note, string $actorId): Order
    {
        $this->assertCourier($courierId);
        $result = $this->book($order, $courierId, $note, $actorId);
        if (! $result['ok']) {
            throw new BusinessRuleViolation($result['error_code'], $result['message'], array_filter(['consignment_id' => $result['consignment_id'] ?? null]));
        }

        return $order->fresh() ?? $order;
    }

    /**
     * Many orders (the orders board), in the requested order.
     *
     * @param  list<string>  $orderIds
     * @param  list<string>|null  $branchIds  WS-01: the caller's branches (null = all); other orders are NOT_FOUND
     * @return list<array{id: string, number: ?string, ok: bool, tracking_number?: ?string, consignment_id?: string, error_code?: string, message?: string}>
     */
    public function many(array $orderIds, string $courierId, string $actorId, ?array $branchIds = null): array
    {
        $this->assertCourier($courierId);
        $ids = array_values(array_unique($orderIds));
        $orders = Order::query()->inBranches($branchIds)->whereIn('id', $ids)->get()->keyBy('id');
        $results = [];
        foreach ($ids as $id) {
            /** @var Order|null $order */
            $order = $orders->get($id);
            $results[] = $order === null
                ? ['id' => $id, 'number' => null, 'ok' => false, 'error_code' => 'NOT_FOUND', 'message' => 'Order not found.']
                : ['id' => $id, 'number' => $order->number] + $this->book($order, $courierId, null, $actorId);
        }

        return $results;
    }

    /**
     * @return array{ok: bool, tracking_number?: ?string, consignment_id?: string, error_code?: string, message?: string}
     */
    private function book(Order $order, string $courierId, ?string $note, string $actorId): array
    {
        $lock = Cache::lock("courier-booking:{$order->id}", self::LOCK_SECONDS);
        if (! $lock->get()) {
            return self::failed(new BusinessRuleViolation('BOOKING_IN_PROGRESS', "{$order->number} is being booked by someone else right now."));
        }

        try {
            $order = $order->fresh(['shippingAddress', 'lines']) ?? $order;
            if ($problem = $this->problem($order)) {
                return self::failed($problem);
            }

            try {
                $booked = $this->gateway->book($courierId, $this->parcel($order, $note));
            } catch (BusinessRuleViolation $e) {
                return self::failed(new BusinessRuleViolation($e->errorCode, "{$order->number}: {$e->getMessage()}"));
            }

            try {
                $this->workflow->ship(
                    $order,
                    $courierId,
                    $booked['tracking_code'] ?? $booked['consignment_id'],
                    $note ?? "Pickup requested (consignment {$booked['consignment_id']})",
                    $actorId,
                    ['consignment_id' => $booked['consignment_id'], 'courier_status' => $booked['status']->raw],
                );
            } catch (Throwable $e) {
                Log::warning('Courier parcel booked but the order was not shipped', ['order' => $order->number, 'consignment_id' => $booked['consignment_id'], 'error' => $e->getMessage()]);

                return self::failed(new BusinessRuleViolation(
                    'BOOKED_NOT_SHIPPED',
                    "{$order->number} was booked with the courier (consignment {$booked['consignment_id']}) but could not be marked shipped: {$e->getMessage()} Cancel the parcel with the courier or ship the order by hand.",
                    ['consignment_id' => $booked['consignment_id']],
                ));
            }

            return ['ok' => true, 'tracking_number' => $booked['tracking_code'] ?? $booked['consignment_id'], 'consignment_id' => $booked['consignment_id']];
        } finally {
            $lock->release();
        }
    }

    /**
     * Why the order cannot be booked, before the courier is asked.
     */
    private function problem(Order $order): ?BusinessRuleViolation
    {
        if ($order->isPickup()) {
            return new BusinessRuleViolation('PICKUP_ORDER', "{$order->number} is collected at {$order->pickup_point_name}; it is not shipped by courier.");
        }
        if ($order->status !== OrderStatus::Processing) {
            return new BusinessRuleViolation('INVALID_STATUS_TRANSITION', "{$order->number} is {$order->status->label()}; only processing orders can be sent to the courier.");
        }
        if (Shipment::query()->where('order_id', $order->id)->exists()) {
            return new BusinessRuleViolation('ALREADY_SHIPPED', "{$order->number} already has a courier shipment.");
        }
        if ($order->shippingAddress === null) {
            return new BusinessRuleViolation('NO_SHIPPING_ADDRESS', "{$order->number} has no delivery address.");
        }

        return null;
    }

    /**
     * @return array{ok: false, error_code: string, message: string, consignment_id?: string}
     */
    private static function failed(BusinessRuleViolation $e): array
    {
        return ['ok' => false, 'error_code' => $e->errorCode, 'message' => $e->getMessage()] + array_filter(['consignment_id' => $e->details['consignment_id'] ?? null]);
    }

    /**
     * @return array{invoice: string, recipient_name: string, recipient_phone: string, recipient_address: string, cod_amount: string, note: ?string, item_description: ?string, item_quantity: int}
     */
    private function parcel(Order $order, ?string $note): array
    {
        $address = $order->shippingAddress;
        $parts = array_filter([$address->address_line, $address->area, $address->district_name, $address->postcode], fn ($p) => is_string($p) && trim($p) !== '');
        $items = $order->lines->map(fn ($l) => rtrim(rtrim((string) $l->quantity, '0'), '.').' x '.$l->product_name.($l->variant_name ? " ({$l->variant_name})" : ''))->implode(', ');

        return [
            'invoice' => $order->number,
            'recipient_name' => mb_substr($address->recipient_name, 0, 100),
            'recipient_phone' => self::localPhone($address->phone !== '' ? $address->phone : $order->contact_phone),
            'recipient_address' => mb_substr(implode(', ', array_map('trim', $parts)), 0, 250),
            'cod_amount' => $this->workflow->codDue($order),
            'note' => self::clip($note ?? $order->notes, 200),
            'item_description' => self::clip($items, 200),
            // SHIP2: Pathao asks for the number of items (whole pieces; weighed lines count as one each, at least).
            'item_quantity' => max(1, (int) $order->lines->sum(fn ($l) => max(1, (int) ceil((float) $l->quantity)))),
        ];
    }

    /** Steadfast wants the 11-digit local number (01XXXXXXXXX). */
    private static function localPhone(string $phone): string
    {
        $digits = preg_replace('/\D+/', '', $phone) ?? '';
        if (str_starts_with($digits, '880')) {
            $digits = substr($digits, 2);
        }

        return $digits;
    }

    private static function clip(?string $text, int $max): ?string
    {
        $text = $text === null ? '' : trim(preg_replace('/\s+/', ' ', $text) ?? '');

        return $text === '' ? null : mb_substr($text, 0, $max);
    }

    private function assertCourier(string $courierId): void
    {
        if ($this->couriers->find($courierId) === null) {
            throw ValidationException::withMessages(['courier_id' => ['The selected courier is not a courier of this store.']]);
        }
        if (! $this->gateway->canBook($courierId)) {
            throw ValidationException::withMessages(['courier_id' => ['The selected courier is not active or not linked to a courier API.']]);
        }
    }
}
