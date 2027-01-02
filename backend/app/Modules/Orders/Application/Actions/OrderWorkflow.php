<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Orders\Application\Contracts\OrderLoyalty;
use App\Modules\Orders\Application\Events\OrderStatusChanged;
use App\Modules\Orders\Application\Services\OnAccountPolicy;
use App\Modules\Orders\Domain\OrderPaymentMethod;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Domain\PaymentStatus;
use App\Modules\Orders\Domain\ShipmentStatus;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderPaymentClaim;
use App\Modules\Orders\Infrastructure\Models\OrderStatusChange;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Orders\Infrastructure\Models\ShipmentEvent;
use App\Modules\Payments\Application\Contracts\PaymentLedger;
use App\Modules\Payments\Domain\LedgerEntry;
use App\Modules\Payments\Domain\PaymentDirection;
use App\Modules\Payments\Domain\PaymentMethod as LedgerMethod;
use App\Modules\Payments\Domain\PaymentSource;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use App\Modules\Shipping\Application\Contracts\CourierDirectory;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Staff steps of a web order. Every step locks the order row, checks the transition
 * (INVALID_STATUS_TRANSITION), appends the status history and is audited (`web_order.*`).
 *
 * Money (ADR-006): confirming a bank transfer records `bank_transfer` and recording the
 * courier's cash-on-delivery remittance records `cash_on_delivery`, both for the order total
 * through PaymentLedger::recordSystem (no drawer). A second payment is ORDER_ALREADY_PAID.
 * COD remittances (E10a) share recordCodPaymentLocked().
 *
 * Shipping (E10a) creates the order's shipment with a courier; courier updates
 * (shipmentEvent) append shipment events, `delivered` delivers the order.
 *
 * BD1a: every status change dispatches OrderStatusChanged after commit.
 *
 * BD1c: confirming the payment with a reference also takes Send Money orders (recorded as
 * `mobile_banking`); an advance already paid on a cash-on-delivery order (`partially_paid`)
 * leaves the rest to the courier: the shipment's `cod_amount` and the COD payment / remittance
 * are `total − paid_total`, after which the order is `paid`.
 *
 * CT3: an order on account is owed from its delivery: `due_date` is set then (never refused
 * for credit reasons: the goods are handed over) and the points are earned, as on a credit sale.
 *
 * ACC1b: delivery queues the order's journal (`web_order`), each payment recorded here its own
 * (`web_order_payment`; a COD payment of a courier remittance is posted with the remittance).
 */
class OrderWorkflow
{
    public function __construct(
        private readonly PaymentLedger $payments,
        private readonly AuditTrail $audit,
        private readonly CourierDirectory $couriers,
        private readonly JournalPoster $journals,
        private readonly OrderLoyalty $loyalty,
        private readonly OnAccountPolicy $onAccount,
    ) {}

    /**
     * Bank transfer (BD1c: or Send Money) received: pending_payment → confirmed, paid.
     */
    public function confirmPayment(Order $order, string $reference, string $actorId): Order
    {
        return $this->locked($order, function (Order $o) use ($reference, $actorId) {
            $this->assertUnpaid($o);
            if ($o->payment_method !== OrderPaymentMethod::BankTransfer && ! $o->payment_method->isSendMoney()) {
                throw new BusinessRuleViolation('INVALID_STATUS_TRANSITION', "{$o->number} is not paid by bank transfer or Send Money.", ['payment_method' => $o->payment_method->value]);
            }
            // BD1c: a TrxID the customer sent is confirmed or rejected on its own, never left behind.
            if (OrderPaymentClaim::query()->where('order_id', $o->id)->where('status', OrderPaymentClaim::SUBMITTED)->exists()) {
                throw new BusinessRuleViolation('PAYMENT_CLAIM_PENDING', "The customer sent a transaction ID for {$o->number}; confirm or reject it instead.", [], 409);
            }
            $from = $o->status;
            $from->assertCanBecome(OrderStatus::Confirmed, $o->number);

            $method = $o->payment_method === OrderPaymentMethod::BankTransfer ? LedgerMethod::BankTransfer : LedgerMethod::MobileBanking;
            $this->journals->queue('web_order_payment', $this->recordPayment($o, $method, $this->balance($o), $reference, $actorId));
            $o->update([
                'status' => OrderStatus::Confirmed,
                'payment_status' => PaymentStatus::Paid,
                'paid_total' => $o->total,
                'confirmed_at' => now(),
                'expires_at' => null,
            ]);
            $this->history($o, $from, OrderStatus::Confirmed, "Payment confirmed ({$reference})", $actorId);
            $this->audit->record('web_order.payment_confirmed', $o, ['status' => $from->value, 'payment_status' => PaymentStatus::Unpaid->value], [
                'status' => OrderStatus::Confirmed->value, 'payment_status' => PaymentStatus::Paid->value, 'amount' => $o->total, 'reference' => $reference,
            ]);
        });
    }

    /**
     * BD1b: a cash-on-delivery order held for a call is confirmed with the customer:
     * pending_confirmation → confirmed (history note: the staff note or "Confirmed after a call").
     */
    public function confirm(Order $order, ?string $note, string $actorId): Order
    {
        return $this->locked($order, function (Order $o) use ($note, $actorId) {
            // pending_payment → confirmed is the bank transfer's payment confirmation, not this.
            if ($o->status !== OrderStatus::PendingConfirmation) {
                throw new BusinessRuleViolation('INVALID_STATUS_TRANSITION', "{$o->number} is {$o->status->label()}; only orders awaiting confirmation can be confirmed.", [
                    'from' => $o->status->value, 'to' => OrderStatus::Confirmed->value, 'allowed' => array_map(fn (OrderStatus $s) => $s->value, $o->status->next()),
                ]);
            }
            $this->move($o, OrderStatus::Confirmed, ['confirmed_at' => now()], $note ?? 'Confirmed after a call', $actorId, 'web_order.confirmed');
        });
    }

    public function process(Order $order, string $actorId): Order
    {
        return $this->locked($order, fn (Order $o) => $this->move($o, OrderStatus::Processing, [], null, $actorId, 'web_order.processing'));
    }

    /**
     * WO1: confirmed | processing → pending_confirmation, e.g. the customer asked to wait. The
     * order keeps its stock and payments; it is confirmed again later (confirm()). The reason
     * goes into the status history and the audit log.
     *
     * @throws BusinessRuleViolation INVALID_STATUS_TRANSITION
     */
    public function backToPending(Order $order, string $reason, string $actorId): Order
    {
        return $this->locked($order, function (Order $o) use ($reason, $actorId) {
            if (! $o->status->canGoBackToPending()) {
                throw new BusinessRuleViolation('INVALID_STATUS_TRANSITION', "{$o->number} is {$o->status->label()}; only confirmed or processing orders can go back to awaiting confirmation.", [
                    'from' => $o->status->value, 'to' => OrderStatus::PendingConfirmation->value, 'allowed' => array_map(fn (OrderStatus $s) => $s->value, $o->status->next()),
                ]);
            }
            $this->record($o, $o->status, OrderStatus::PendingConfirmation, [], $reason, $actorId, 'web_order.back_to_pending');
        });
    }

    /**
     * processing → shipped (E10a): the parcel goes to an active courier — a shipment with the
     * amount the courier collects (the total of an unpaid COD order, else 0) and its first
     * event `handed_over`. The order keeps the courier name and tracking number too.
     *
     * @throws ValidationException courier_id (unknown or inactive courier)
     * @throws BusinessRuleViolation PICKUP_ORDER
     */
    /**
     * SHIP1: `$booking` = `{consignment_id, courier_status}` when the parcel was booked through
     * the courier's API (BookCourierParcels) — kept on the shipment for the status sync.
     *
     * @param  array{consignment_id: string, courier_status: string}|null  $booking
     */
    public function ship(Order $order, string $courierId, ?string $trackingNumber, ?string $note, string $actorId, ?array $booking = null): Order
    {
        // BD3: before the courier check — for a pickup order no courier is right.
        $this->assertDelivery($order);
        $courier = $this->couriers->find($courierId);
        if ($courier === null || ! $courier['is_active']) {
            throw ValidationException::withMessages(['courier_id' => ['The selected courier is not an active courier.']]);
        }

        return $this->locked($order, function (Order $o) use ($courier, $trackingNumber, $note, $actorId, $booking) {
            $now = CarbonImmutable::now();
            $this->move($o, OrderStatus::Shipped, [
                'courier_name' => $courier['name'],
                'tracking_number' => $trackingNumber,
                'shipped_at' => $now,
            ], trim($courier['name'].' '.($trackingNumber ?? '')), $actorId, 'web_order.shipped');

            $shipment = Shipment::query()->create([
                'organization_id' => $o->organization_id,
                'order_id' => $o->id,
                'courier_id' => $courier['id'],
                'courier_name' => $courier['name'],
                'tracking_number' => $trackingNumber,
                'consignment_id' => $booking['consignment_id'] ?? null,
                'courier_status' => $booking['courier_status'] ?? null,
                'courier_synced_at' => $booking === null ? null : $now,
                'status' => ShipmentStatus::HandedOver,
                'cod_amount' => $this->codDue($o),
                'shipped_at' => $now,
                'created_by' => $actorId,
            ]);
            $this->event($shipment, ShipmentStatus::HandedOver, $note, $now, $actorId);
        });
    }

    /**
     * What the courier collects at the door: what is left to pay on an unpaid cash-on-delivery
     * order (BD1c: an advance paid already is not collected again), else 0.
     */
    public function codDue(Order $o): string
    {
        return $o->payment_method === OrderPaymentMethod::CashOnDelivery && $o->payment_status->owesMoney() ? $this->balance($o) : '0.00';
    }

    /**
     * BD3: processing → shipped for a pickup order: the items are packed and waiting at the
     * pickup point (`ready_at`; no courier, no shipment). `order_ready` text message. Delivery
     * orders cannot be marked ready (`NOT_PICKUP_ORDER`).
     */
    public function ready(Order $order, ?string $note, string $actorId): Order
    {
        return $this->locked($order, function (Order $o) use ($note, $actorId) {
            if (! $o->isPickup()) {
                throw new BusinessRuleViolation('NOT_PICKUP_ORDER', "{$o->number} is delivered to an address; ship it instead.");
            }
            $this->move($o, OrderStatus::Shipped, ['ready_at' => CarbonImmutable::now()], $note ?? "Ready for pickup at {$o->pickup_point_name}", $actorId, 'web_order.ready');
        });
    }

    /**
     * shipped → delivered. With a shipment (E10a) the parcel becomes delivered too and gets a
     * `delivered` event; a parcel returned to the sender cannot be delivered. BD3: a pickup
     * order is collected by the customer.
     */
    public function deliver(Order $order, string $actorId): Order
    {
        return $this->locked($order, fn (Order $o) => $this->deliverLocked($o, null, null, $actorId));
    }

    /**
     * WO4: processing → delivered for a delivery order the store hands over itself (own rider,
     * or given at the shop): no courier and no shipment. Delivered as with deliver() — the
     * journal is queued and a paid order earns points; an unpaid cash-on-delivery order is
     * then paid with recordCodPayment(). Pickup orders use ready() + deliver() (PICKUP_ORDER).
     * This is the only way from processing straight to delivered (OrderStatus::next() keeps
     * shipped in between for every other step).
     *
     * @throws BusinessRuleViolation PICKUP_ORDER | INVALID_STATUS_TRANSITION
     */
    public function deliverDirect(Order $order, ?string $note, string $actorId): Order
    {
        return $this->locked($order, function (Order $o) use ($note, $actorId) {
            $this->assertDelivery($o);
            if ($o->status !== OrderStatus::Processing) {
                throw new BusinessRuleViolation('INVALID_STATUS_TRANSITION', "{$o->number} is {$o->status->label()}; only processing orders can be delivered without a courier.", [
                    'from' => $o->status->value, 'to' => OrderStatus::Delivered->value, 'allowed' => array_map(fn (OrderStatus $s) => $s->value, $o->status->next()),
                ]);
            }
            $this->record($o, OrderStatus::Processing, OrderStatus::Delivered, $this->deliveredAt($o, CarbonImmutable::now()), $note ?? 'Delivered without a courier', $actorId, 'web_order.delivered_direct');
            $this->journals->queue('web_order', $o->id);
            if ($o->payment_status === PaymentStatus::Paid || $o->isOnAccount()) {
                $this->awardPoints($o);
            }
        });
    }

    /**
     * A courier update on the order's shipment (E10a): `in_transit`, `delivered` (the order is
     * delivered, as with deliver()) or `returned` (refused / undeliverable: the parcel comes back;
     * the unpaid order may then be cancelled with restock). Orders shipped before E10a have no
     * shipment: SHIPMENT_NOT_FOUND.
     */
    public function shipmentEvent(Order $order, ShipmentStatus $status, ?string $note, ?CarbonImmutable $occurredAt, ?string $actorId): Order
    {
        return $this->locked($order, function (Order $o) use ($status, $note, $occurredAt, $actorId) {
            $this->assertDelivery($o);
            $shipment = $this->lockedShipment($o);
            $at = $occurredAt ?? CarbonImmutable::now();
            if ($at->lessThan($shipment->shipped_at)) {
                throw ValidationException::withMessages(['occurred_at' => ['The update cannot be earlier than the hand-over to the courier.']]);
            }

            if ($status === ShipmentStatus::Delivered) {
                if ($o->status !== OrderStatus::Shipped) {
                    $shipment->status->assertCanBecome($status, $o->number);
                }
                $this->deliverLocked($o, $note, $at, $actorId);

                return;
            }
            $from = $shipment->status;
            $from->assertCanBecome($status, $o->number);
            if ($o->status !== OrderStatus::Shipped) {
                throw new BusinessRuleViolation('INVALID_STATUS_TRANSITION', "{$o->number} is {$o->status->label()}; its parcel cannot change any more.", [
                    'from' => $from->value, 'to' => $status->value, 'allowed' => [],
                ]);
            }
            $shipment->update(['status' => $status] + ($status === ShipmentStatus::Returned ? ['returned_at' => $at] : []));
            $this->event($shipment, $status, $note, $at, $actorId);
            $this->audit->record($status === ShipmentStatus::Returned ? 'web_order.shipment_returned' : 'web_order.shipment_updated', $o, ['shipment_status' => $from->value], [
                'shipment_status' => $status->value, 'number' => $o->number, 'note' => $note, 'occurred_at' => $at->format(DATE_ATOM),
            ]);
        });
    }

    /**
     * The courier's cash-on-delivery remittance arrived: only COD orders that are shipped or delivered.
     */
    public function recordCodPayment(Order $order, ?string $reference, string $actorId): Order
    {
        return $this->locked($order, fn (Order $o) => $this->journals->queue('web_order_payment', $this->recordCodPaymentLocked($o, $reference, $actorId)));
    }

    /**
     * The cash-on-delivery payment of an order the caller already locked inside its
     * transaction: the single path shared by "Record COD payment" and courier COD
     * remittances (E10a) — `cash_on_delivery` in the ledger for what is left to pay (the order
     * total, BD1c: less an advance already paid), order paid. Returns the ledger entry's id.
     */
    public function recordCodPaymentLocked(Order $o, ?string $reference, string $actorId): string
    {
        if (! $o->payment_status->owesMoney()) {
            throw new BusinessRuleViolation('ORDER_ALREADY_PAID', "{$o->number} is already paid.");
        }
        if ($o->payment_method !== OrderPaymentMethod::CashOnDelivery || ! in_array($o->status, [OrderStatus::Shipped, OrderStatus::Delivered], true)) {
            throw new BusinessRuleViolation('INVALID_STATUS_TRANSITION', "A cash-on-delivery payment can only be recorded for a shipped or delivered cash-on-delivery order; {$o->number} is {$o->status->label()}.", [
                'status' => $o->status->value,
                'payment_method' => $o->payment_method->value,
            ]);
        }
        // A parcel returned to the sender collected no cash: it is cancelled and restocked instead.
        if (Shipment::query()->where('order_id', $o->id)->where('status', ShipmentStatus::Returned)->exists()) {
            throw new BusinessRuleViolation('INVALID_STATUS_TRANSITION', "{$o->number} came back to the sender, so no cash on delivery was collected; cancel it to restock instead.", [
                'status' => $o->status->value,
                'shipment_status' => ShipmentStatus::Returned->value,
            ]);
        }

        $amount = $this->balance($o);
        $paymentFrom = $o->payment_status;
        $entryId = $this->recordPayment($o, LedgerMethod::CashOnDelivery, $amount, $reference, $actorId);
        $o->update(['payment_status' => PaymentStatus::Paid, 'paid_total' => $o->total]);
        if ($o->status === OrderStatus::Delivered) {
            $this->awardPoints($o);
        }
        $this->audit->record('web_order.cod_payment_recorded', $o, ['payment_status' => $paymentFrom->value], [
            'payment_status' => PaymentStatus::Paid->value, 'amount' => $amount, 'reference' => $reference,
        ]);

        return $entryId;
    }

    private function deliverLocked(Order $o, ?string $note, ?CarbonImmutable $at, ?string $actorId): void
    {
        $at ??= CarbonImmutable::now();
        // BD3: a pickup order is collected at the pickup point.
        if ($o->isPickup()) {
            $note ??= 'Collected by the customer';
        }
        $shipment = Shipment::query()->where('order_id', $o->id)->lockForUpdate()->first();
        if ($shipment !== null && $o->status === OrderStatus::Shipped) {
            $shipment->status->assertCanBecome(ShipmentStatus::Delivered, $o->number);
        }
        $this->move($o, OrderStatus::Delivered, $this->deliveredAt($o, $at), $note, $actorId, 'web_order.delivered');
        if ($shipment !== null) {
            $shipment->update(['status' => ShipmentStatus::Delivered, 'delivered_at' => $at]);
            $this->event($shipment, ShipmentStatus::Delivered, $note, $at, $actorId);
        }
        $this->journals->queue('web_order', $o->id);
        if ($o->payment_status === PaymentStatus::Paid || $o->isOnAccount()) {
            $this->awardPoints($o);
        }
    }

    /**
     * CT3: with the day an order on account must be paid by.
     *
     * @return array<string, mixed>
     */
    private function deliveredAt(Order $o, CarbonImmutable $at): array
    {
        return ['delivered_at' => $at] + ($o->isOnAccount() ? ['due_date' => $this->onAccount->payBy($o, $at)] : []);
    }

    /**
     * LOY2: a delivered and paid order (CT3: or one on account) earns points on the goods (total less delivery and the COD fee).
     */
    public function awardPoints(Order $o): void
    {
        if ($o->customer_id === null) {
            return;
        }
        $goods = Decimal::sub(Decimal::sub(Decimal::add($o->total, $o->shipping_discount, 2), $o->shipping_total, 2), $o->cod_fee, 2);
        $this->loyalty->award($o->customer_id, Decimal::isNegative($goods) ? '0.00' : $goods, $o->id, $o->number);
    }

    /**
     * BD3: couriers and shipments are for delivery orders only.
     *
     * @throws BusinessRuleViolation PICKUP_ORDER
     */
    private function assertDelivery(Order $o): void
    {
        if ($o->isPickup()) {
            throw new BusinessRuleViolation('PICKUP_ORDER', "{$o->number} is collected at {$o->pickup_point_name}; it is not shipped by courier.", ['pickup_point_name' => $o->pickup_point_name]);
        }
    }

    /**
     * @throws BusinessRuleViolation SHIPMENT_NOT_FOUND
     */
    private function lockedShipment(Order $o): Shipment
    {
        return Shipment::query()->where('order_id', $o->id)->lockForUpdate()->first()
            ?? throw new BusinessRuleViolation('SHIPMENT_NOT_FOUND', "{$o->number} has no courier shipment to update.", ['status' => $o->status->value]);
    }

    private function event(Shipment $shipment, ShipmentStatus $status, ?string $note, CarbonInterface $at, ?string $actorId): void
    {
        ShipmentEvent::query()->create([
            'organization_id' => $shipment->organization_id,
            'shipment_id' => $shipment->id,
            'status' => $status,
            'note' => $note === null || $note === '' ? null : mb_substr($note, 0, 200),
            'occurred_at' => $at,
            'created_by' => $actorId,
            'created_at' => now(),
        ]);
    }

    /**
     * @param  Closure(Order): mixed  $step
     */
    private function locked(Order $order, Closure $step): Order
    {
        return DB::transaction(function () use ($order, $step) {
            /** @var Order $locked */
            $locked = Order::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            $step($locked);

            return $locked;
        });
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function move(Order $o, OrderStatus $to, array $attributes, ?string $note, ?string $actorId, string $action): void
    {
        $from = $o->status;
        $from->assertCanBecome($to, $o->number);
        $this->record($o, $from, $to, $attributes, $note, $actorId, $action);
    }

    /**
     * The change itself, once allowed: the order, its status history and the audit log.
     *
     * @param  array<string, mixed>  $attributes
     */
    private function record(Order $o, OrderStatus $from, OrderStatus $to, array $attributes, ?string $note, ?string $actorId, string $action): void
    {
        $o->update(['status' => $to] + $attributes);
        $this->history($o, $from, $to, $note === '' ? null : $note, $actorId);
        $this->audit->record($action, $o, ['status' => $from->value], ['status' => $to->value, 'number' => $o->number] + array_map(
            fn ($v) => $v instanceof \DateTimeInterface ? $v->format(DATE_ATOM) : $v,
            $attributes,
        ));
    }

    private function assertUnpaid(Order $o): void
    {
        if ($o->payment_status->isPaid()) {
            throw new BusinessRuleViolation('ORDER_ALREADY_PAID', "{$o->number} is already paid.");
        }
    }

    /**
     * @return string the ledger entry's id
     */
    private function recordPayment(Order $o, LedgerMethod $method, string $amount, ?string $reference, string $actorId): string
    {
        $id = (string) Str::uuid7();
        $this->payments->recordSystem($o->branch_id, [
            new LedgerEntry(PaymentDirection::In, $method, $amount, $o->customer_id, $reference, "Web order {$o->number}", $id,
                wallet: $method === LedgerMethod::MobileBanking ? $o->payment_method->wallet() : null),
        ], new PaymentSource(PaymentSource::ONLINE_ORDER, $o->id, $o->number), $actorId);

        return $id;
    }

    /**
     * BD1c: what is left to pay — the total less what was paid already (an advance).
     */
    private function balance(Order $o): string
    {
        return Money::of((string) $o->total, $o->currency)->minus(Money::of((string) $o->paid_total, $o->currency))->amount();
    }

    private function history(Order $o, OrderStatus $from, OrderStatus $to, ?string $note, ?string $actorId): void
    {
        OrderStatusChange::query()->create([
            'organization_id' => $o->organization_id,
            'order_id' => $o->id,
            'from_status' => $from,
            'to_status' => $to,
            'note' => $note === null ? null : mb_substr($note, 0, 255),
            'actor_user_id' => $actorId,
            // SHIP1: courier status sync (webhook / scheduled check) has no staff member.
            'actor_type' => $actorId === null ? 'system' : 'staff',
            'created_at' => now(),
        ]);
        // BD1a: after the step's transaction commits (order SMS and other listeners).
        event(new OrderStatusChanged($o->organization_id, $o->id, $from->value, $to->value, $actorId === null ? 'system' : 'staff'));
    }
}
