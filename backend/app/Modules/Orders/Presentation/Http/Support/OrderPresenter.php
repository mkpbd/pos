<?php

namespace App\Modules\Orders\Presentation\Http\Support;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\OnlinePayments\Application\Contracts\CheckoutPaymentMethods;
use App\Modules\Orders\Application\Actions\CancelOrder;
use App\Modules\Orders\Application\Actions\CancelOwnOrder;
use App\Modules\Orders\Application\Contracts\OrderCampaigns;
use App\Modules\Orders\Application\Contracts\OrderLineReviews;
use App\Modules\Orders\Application\Queries\PhoneDeliveryReport;
use App\Modules\Orders\Application\Services\OrderEditability;
use App\Modules\Orders\Application\Services\ReturnPolicy;
use App\Modules\Orders\Domain\OrderPaymentMethod;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Domain\PaymentStatus;
use App\Modules\Orders\Domain\ShipmentStatus;
use App\Modules\Orders\Infrastructure\Models\CodRemittance;
use App\Modules\Orders\Infrastructure\Models\CodRemittanceLine;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderLine;
use App\Modules\Orders\Infrastructure\Models\OrderNote;
use App\Modules\Orders\Infrastructure\Models\OrderPromotion;
use App\Modules\Orders\Infrastructure\Models\OrderStatusChange;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Orders\Infrastructure\Models\ShipmentEvent;
use App\Modules\Payments\Application\Contracts\PaymentLedger;
use App\Modules\Payments\Domain\PaymentSource;
use App\Modules\Sales\Domain\MushakInvoice;
use App\Modules\Sales\Domain\TaxMode;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use App\Modules\Shipping\Application\Contracts\CourierDirectory;
use App\Modules\Shipping\Application\Contracts\PickupPointDirectory;
use App\Modules\Shipping\Domain\CourierParcelStatus;
use App\Modules\Shipping\Domain\CourierProvider;
use App\Modules\Users\Application\Contracts\UserDirectory;

/**
 * Shapes web orders for the storefront (confirmation / status page) and for staff.
 */
class OrderPresenter
{
    public function __construct(
        private readonly CheckoutPaymentMethods $paymentMethods,
        private readonly PaymentLedger $payments,
        private readonly UserDirectory $users,
        private readonly CustomerDirectory $customers,
        private readonly OrderLineReviews $reviews,
        private readonly CourierDirectory $couriers,
        private readonly ReturnPolicy $returnPolicy,
        private readonly ReturnPresenter $returns,
        private readonly OrderCampaigns $campaigns,
        // BD1b: the contact phone's delivery history on the staff detail.
        private readonly PhoneDeliveryReport $phoneReport,
        // BD1b: staff-entered orders and order edits on the staff detail.
        private readonly OrderEditsPresenter $edits,
        // BD1c: Send Money payments due and payment claims.
        private readonly PaymentClaimPresenter $claims,
        // BD3: the pickup point's branch address and phone, and its instructions.
        private readonly BranchDirectory $branches,
        private readonly PickupPointDirectory $pickupPoints,
    ) {}

    /**
     * What the shopper sees.
     *
     * @return array<string, mixed>
     */
    public function storefront(Order $order): array
    {
        $order->loadMissing(['lines', 'shippingAddress', 'history', 'promotions', 'shipment']);
        $address = $order->shippingAddress;

        return [
            'number' => $order->number,
            'status' => $order->status->value,
            'status_label' => self::statusLabel($order, $order->status),
            // BD3: `delivery` | `pickup`; the pickup point of a pickup order (null for delivery).
            'fulfilment' => $order->fulfilment,
            'pickup_point' => $this->pickupPoint($order),
            'payment_status' => $order->payment_status->value,
            'payment_method' => $order->payment_method->value,
            'payment_method_label' => $this->methodLabel($order->payment_method),
            'payment_instructions' => $this->instructions($order),
            // BD1c: what is still to be paid by Send Money (with the latest claim), or null.
            'payment_due' => $this->claims->due($order),
            // E12b: the language the order was placed in (en | bn).
            'locale' => $order->locale ?? 'en',
            'placed_at' => $order->placed_at->toIso8601String(),
            'expires_at' => $order->expires_at?->toIso8601String(),
            'contact' => ['name' => $order->contact_name, 'email' => $order->contact_email, 'phone' => $order->contact_phone],
            'shipping_address' => $address === null ? null : [
                'recipient_name' => $address->recipient_name,
                'phone' => $address->phone,
                'division' => $address->division_name,
                'district' => $address->district_name,
                'area' => $address->area,
                'address_line' => $address->address_line,
                'postcode' => $address->postcode,
            ],
            'shipping_method_name' => $order->shipping_method_name,
            'eta_min_days' => $order->eta_min_days,
            'eta_max_days' => $order->eta_max_days,
            'lines' => $order->lines->map(fn (OrderLine $l) => [
                'product_name' => $l->product_name,
                'variant_name' => $l->variant_name,
                'sku' => $l->sku,
                'image_url' => $l->image_url,
                'quantity' => self::quantity((string) $l->quantity),
                'unit_price' => (string) $l->unit_price,
                // Quantity × unit price (as in the cart), so the lines add up to the subtotal.
                'line_total' => (string) $l->line_subtotal,
                // Product discount + share of the order discount (E8b).
                'discount_amount' => (string) $l->discount_amount,
                'product_url' => $l->product_slug === null ? null : '/product/'.$l->product_slug,
            ])->values()->all(),
            'subtotal' => (string) $order->subtotal,
            'discount_total' => (string) $order->discount_total,
            'tax_total' => (string) $order->tax_total,
            'shipping_total' => (string) $order->shipping_total,
            'shipping_discount' => (string) $order->shipping_discount,
            // BD2a: the delivery method's fee before free_over / promotions, explained (null before BD2a
            // and for BD3 pickup orders, which have no delivery fee).
            'shipping_breakdown' => $order->shipping_base_fee === null || $order->fulfilment === Order::FULFILMENT_PICKUP ? null : [
                'base_fee' => (string) $order->shipping_base_fee,
                'area_adjustment' => (string) $order->shipping_area_adjustment,
                'weight_fee' => (string) $order->shipping_weight_fee,
            ],
            'promotions' => $order->promotions->map(fn (OrderPromotion $p) => [
                'name' => $p->name,
                'kind' => $p->kind,
                'amount' => (string) $p->amount,
            ])->values()->all(),
            'coupon_code' => $order->coupon_code,
            'cod_fee' => (string) $order->cod_fee,
            'total' => (string) $order->total,
            'on_account' => self::onAccount($order),
            'currency' => $order->currency,
            'prices_include_tax' => $order->tax_mode === TaxMode::Inclusive,
            'courier_name' => $order->courier_name,
            'tracking_number' => $order->tracking_number,
            // E10a: the courier's parcel tracking link (null without a courier template or number).
            'tracking_url' => $this->trackingUrl($order),
            // BD1b: staff edits (from = to) are not status steps for the shopper.
            'history' => $order->history->reject(fn (OrderStatusChange $h) => $h->from_status === $h->to_status)->map(fn (OrderStatusChange $h) => [
                'status' => $h->to_status->value,
                'label' => self::statusLabel($order, $h->to_status),
                'at' => $h->created_at->toIso8601String(),
            ])->values()->all(),
        ];
    }

    /**
     * CT3: an order bought on credit: `amount` (the total less what was refunded, off the
     * customer's dues or paid back), `credit_days` (to pay, from delivery) and `due_date` (set
     * at delivery); null for others and for a cancelled or failed order: nothing is owed for it.
     * Payments settle the customer's dues as a whole, not this order.
     *
     * @return array{amount: string, credit_days: int, due_date: ?string}|null
     */
    private static function onAccount(Order $order): ?array
    {
        return ! $order->isOnAccount() || in_array($order->status, [OrderStatus::Cancelled, OrderStatus::Failed], true) ? null : [
            'amount' => Decimal::sub(Decimal::sub((string) $order->total, (string) $order->credited_total, 2), (string) $order->refunded_total, 2),
            'credit_days' => (int) $order->credit_days,
            'due_date' => $order->due_date?->toDateString(),
        ];
    }

    /**
     * BD3: a pickup order's `shipped` is "Ready for pickup" and its `delivered` "Collected".
     */
    public static function statusLabel(Order $order, OrderStatus $status): string
    {
        if ($order->isPickup()) {
            return match ($status) {
                OrderStatus::Shipped => 'Ready for pickup',
                OrderStatus::Delivered => 'Collected',
                default => $status->label(),
            };
        }

        return $status->label();
    }

    /**
     * BD3: the pickup point of a pickup order with its branch's address and phone, or null.
     *
     * @return array{id: ?string, name: ?string, instructions: ?string, branch: array{name: ?string, address: ?string, phone: ?string}}|null
     */
    /**
     * CF1: `[{label, value}]` — the shopper's answers to the store's own checkout fields.
     *
     * @return list<array{label: string, value: string}>
     */
    public static function customFields(Order $order): array
    {
        return array_values(array_map(fn (array $a) => ['label' => (string) ($a['label'] ?? ''), 'value' => (string) ($a['value'] ?? '')], $order->custom_fields ?? []));
    }

    private function pickupPoint(Order $order): ?array
    {
        if (! $order->isPickup()) {
            return null;
        }
        $branch = $this->branches->profile($order->branch_id, $order->organization_id);
        $point = $order->pickup_point_id === null ? null : $this->pickupPoints->find($order->pickup_point_id);

        return [
            'id' => $order->pickup_point_id,
            'name' => $order->pickup_point_name,
            'instructions' => $point['instructions'] ?? null,
            'branch' => ['name' => $branch['name'] ?? null, 'address' => $branch['address'] ?? null, 'phone' => $branch['phone'] ?? null],
        ];
    }

    /**
     * BD1a: what "track my order" shows to someone who knows the order number and mobile
     * number — status, payment, total, item count, status history and the courier parcel; no
     * name, address, lines or e-mail.
     *
     * @return array<string, mixed>
     */
    public function tracking(Order $order): array
    {
        $order->loadMissing(['lines', 'history', 'shipment']);
        $shipment = $order->shipment;
        // Whole quantities count their units; a weighed (fractional) line counts as one item.
        $items = $order->lines->sum(function (OrderLine $l) {
            $quantity = Decimal::round((string) $l->quantity, 3);

            return Decimal::compare($quantity, Decimal::round($quantity, 0)) === 0 ? max(1, (int) $quantity) : 1;
        });

        return [
            'number' => $order->number,
            'status' => $order->status->value,
            // BD3: `delivery` | `pickup` (a pickup order's `shipped` reads "ready for pickup").
            'fulfilment' => $order->fulfilment,
            'payment_method' => $order->payment_method->value,
            'payment_status' => $order->payment_status->value,
            'placed_at' => $order->placed_at->toIso8601String(),
            'total' => (string) $order->total,
            'currency' => $order->currency,
            'item_count' => (int) $items,
            // BD1c: what is still to be paid by Send Money (with the latest claim), or null.
            'payment_due' => $this->claims->due($order),
            'history' => $order->history->reject(fn (OrderStatusChange $h) => $h->from_status === $h->to_status)->map(fn (OrderStatusChange $h) => [
                'status' => $h->to_status->value,
                'at' => $h->created_at->toIso8601String(),
            ])->values()->all(),
            'shipment' => $shipment === null ? null : [
                'courier_name' => $shipment->courier_name,
                'tracking_number' => $shipment->tracking_number,
                'tracking_url' => $this->trackingUrl($order),
                'status' => $shipment->status->value,
            ],
        ];
    }

    /**
     * The customer's own order in the account area (E9): the storefront view plus
     * `can_cancel`, the cancellation reason, and per line `product_id`, `variant_id`, the
     * customer's `review` of the product (`{id, rating, status}` or null) and `reviewable`
     * (delivered and not reviewed yet).
     *
     * E10b: per line `id` (the order line id returns refer to) and `returnable_quantity`;
     * `returnable` (a return can be requested now), `return_deadline` (ISO; null before
     * delivery or with returns off), `return_unavailable_reason` (null | not_delivered |
     * not_paid | returns_disabled | window_closed | nothing_left), `payment_status_label`,
     * `refunded_total` and `returns` (ReturnPresenter::customer of each, oldest first).
     *
     * @return array<string, mixed>
     */
    public function account(Order $order, string $customerId): array
    {
        $view = $this->storefront($order);
        $lines = $order->lines->values();
        $reviews = $this->reviews->ofCustomer($customerId, array_values(array_unique($lines->pluck('product_id')->all())));
        $delivered = $order->status === OrderStatus::Delivered;
        $blocker = $this->returnPolicy->blocker($order);
        $returnable = $this->returnPolicy->returnable($order);
        $returns = $order->returns()->with(['order', 'lines.orderLine'])->get();
        if ($blocker === null && array_filter($returnable, fn (string $q) => Decimal::compare($q, '0') > 0) === []) {
            $blocker = 'nothing_left';
        }

        foreach ($view['lines'] as $i => $line) {
            /** @var OrderLine $source */
            $source = $lines[$i];
            $review = $reviews[$source->product_id] ?? null;
            $view['lines'][$i] = ['id' => $source->id, 'product_id' => $source->product_id, 'variant_id' => $source->variant_id] + $line + [
                'review' => $review,
                'reviewable' => $delivered && $review === null,
                'returnable_quantity' => self::quantity($blocker === null || $blocker === 'nothing_left' ? $returnable[$source->id] ?? '0' : '0'),
            ];
        }

        return $view + [
            'can_cancel' => CancelOwnOrder::allowed($order),
            'cancelled_at' => $order->cancelled_at?->toIso8601String(),
            'cancel_reason' => $order->cancel_reason,
            'payment_status_label' => $order->payment_status->label(),
            'refunded_total' => (string) $order->refunded_total,
            'returnable' => $blocker === null,
            'return_deadline' => $this->returnPolicy->deadline($order)?->toIso8601String(),
            'return_unavailable_reason' => $blocker,
            'returns' => $returns->map(fn ($r) => $this->returns->customer($r))->values()->all(),
        ];
    }

    /**
     * A row of the customer's order history (E9). Expects `lines` and `lines_sum_quantity`.
     *
     * @return array<string, mixed>
     */
    public function accountRow(Order $order): array
    {
        /** @var OrderLine|null $first */
        $first = $order->lines->sortBy('position')->first();

        return [
            'number' => $order->number,
            'placed_at' => $order->placed_at->toIso8601String(),
            'status' => $order->status->value,
            'status_label' => self::statusLabel($order, $order->status),
            // BD3: `delivery` | `pickup`.
            'fulfilment' => $order->fulfilment,
            'payment_status' => $order->payment_status->value,
            'payment_method' => $order->payment_method->value,
            'payment_method_label' => $this->methodLabel($order->payment_method),
            'item_count' => self::quantity(Decimal::round((string) ($order->getAttribute('lines_sum_quantity') ?? '0'), 3)),
            'total' => (string) $order->total,
            'currency' => $order->currency,
            'first_item' => $first === null ? null : ['name' => $first->product_name, 'image_url' => $first->image_url],
        ];
    }

    /**
     * customer | staff | system (rows from before E9 without the column: derived).
     */
    private static function actorType(OrderStatusChange $h): string
    {
        return $h->actor_type ?? ($h->actor_user_id !== null ? 'staff' : ($h->from_status === null ? 'customer' : 'system'));
    }

    /**
     * The full order for staff: everything the shopper sees plus customer, client details,
     * notes, cancellation, history with actors, ledger payments and the allowed actions.
     *
     * @return array<string, mixed>
     */
    public function staff(Order $order, bool $canManage, bool $canRefund = false, bool $canEdit = false): array
    {
        $view = $this->storefront($order);
        $returns = $order->returns()->get();
        $payments = $this->payments->entriesOf(PaymentSource::ONLINE_ORDER, $order->id);
        foreach ($returns as $return) {
            array_push($payments, ...$this->payments->entriesOf(PaymentSource::ONLINE_ORDER_REFUND, $return->id));
        }
        // E11: the refund of a paid order that was cancelled.
        array_push($payments, ...$this->payments->entriesOf(PaymentSource::ONLINE_ORDER_REFUND, $order->id));
        $returnable = $this->returnPolicy->returnable($order);
        foreach ($view['lines'] as $i => $line) {
            $source = $order->lines->values()[$i];
            // BD1b: `variant_id` for the edit form.
            $view['lines'][$i] = ['id' => $source->id, 'variant_id' => $source->variant_id] + $line + ['returnable_quantity' => self::quantity($returnable[$source->id] ?? '0')];
        }
        $view['shipping_address'] = $this->edits->address($order, $view['shipping_address']);
        $deadline = $this->returnPolicy->deadline($order);
        $shipment = $order->shipment;
        $shipment?->loadMissing('events');
        $staffNotes = $order->staffNotes()->get();
        $actorIds = array_values(array_filter([
            ...$staffNotes->pluck('actor_user_id')->all(),
            ...$order->history->pluck('actor_user_id')->all(),
            ...array_column($payments, 'created_by'),
            $order->cancelled_by,
            ...($shipment?->events->pluck('created_by')->all() ?? []),
        ]));
        $names = $this->users->names($order->organization_id, $actorIds);
        $customer = $order->customer_id === null ? null : ($this->customers->summaries($order->organization_id, [$order->customer_id])[$order->customer_id] ?? null);

        $view['history'] = $order->history->map(fn (OrderStatusChange $h) => [
            'from_status' => $h->from_status?->value,
            'status' => $h->to_status->value,
            'label' => self::statusLabel($order, $h->to_status),
            'note' => $h->note,
            'at' => $h->created_at->toIso8601String(),
            'actor_type' => self::actorType($h),
            'actor' => $h->actor_user_id === null ? null : ['id' => $h->actor_user_id, 'name' => $names[$h->actor_user_id] ?? null],
        ])->values()->all();

        return ['id' => $order->id] + $view + [
            'payment_status_label' => $order->payment_status->label(),
            'paid_total' => (string) $order->paid_total,
            // E10b: refunds booked on returns, the return window and the order's returns.
            'refunded_total' => (string) $order->refunded_total,
            // CT3: what returns took off the due of an order on account.
            'credited_total' => (string) $order->credited_total,
            'return_deadline' => $deadline?->toIso8601String(),
            'return_window_open' => $this->returnPolicy->blocker($order) === null,
            'returns' => ReturnPresenter::summaries($returns),
            'customer' => $customer === null ? null : ['id' => $customer['id'], 'name' => $customer['name'], 'code' => $customer['code']],
            'customer_account_id' => $order->customer_account_id,
            // P2a: where it was placed and the campaign the shopper came from.
            'source' => $order->source,
            // BD1b: channel, created_by, revision, edits and the edit form's ids.
            ...$this->edits->details($order),
            'attribution' => $order->attribution,
            'campaign' => $this->campaigns->campaignsFor(['o' => $order->attribution])['o'] ?? null,
            'ip' => $order->ip,
            'user_agent' => $order->user_agent,
            'notes' => $order->notes,
            // WO3: internal staff notes, newest first.
            'staff_notes' => $staffNotes->map(fn (OrderNote $n) => [
                'id' => $n->id,
                'body' => $n->body,
                'at' => $n->created_at->toIso8601String(),
                'author' => $n->actor_user_id === null ? null : ['id' => $n->actor_user_id, 'name' => $names[$n->actor_user_id] ?? null],
            ])->values()->all(),
            // CF1: answers to the store's own checkout fields.
            'custom_fields' => self::customFields($order),
            'cancelled_at' => $order->cancelled_at?->toIso8601String(),
            'cancelled_by' => $order->cancelled_by === null ? null : ['id' => $order->cancelled_by, 'name' => $names[$order->cancelled_by] ?? null],
            'cancel_reason' => $order->cancel_reason,
            'confirmed_at' => $order->confirmed_at?->toIso8601String(),
            'shipped_at' => $order->shipped_at?->toIso8601String(),
            // BD3: when a pickup order became ready for pickup.
            'ready_at' => $order->ready_at?->toIso8601String(),
            'delivered_at' => $order->delivered_at?->toIso8601String(),
            'payments' => array_map(fn (array $p) => [
                'method' => $p['method'],
                'method_label' => $p['method_label'],
                'direction' => $p['direction'],
                'amount' => $p['amount'],
                'reference' => $p['reference'],
                'recorded_at' => $p['created_at'],
                'recorded_by' => $p['created_by'] === null ? null : ['id' => $p['created_by'], 'name' => $names[$p['created_by']] ?? null],
            ], $payments),
            // E10a: the courier parcel (null before shipping and for orders shipped before E10a).
            'shipment' => $shipment === null ? null : [
                'id' => $shipment->id,
                'courier' => $shipment->courier_id === null ? null : ['id' => $shipment->courier_id, 'name' => $shipment->courier_name],
                'courier_name' => $shipment->courier_name,
                'tracking_number' => $shipment->tracking_number,
                'tracking_url' => $view['tracking_url'],
                // SHIP1: booked through a courier API — the courier's consignment id and own last status.
                'consignment_id' => $shipment->consignment_id,
                'courier_status' => $shipment->courier_status,
                'courier_status_label' => $this->courierStatusLabel($shipment->courier_id, $shipment->courier_status),
                'courier_synced_at' => $shipment->courier_synced_at?->toIso8601String(),
                'status' => $shipment->status->value,
                'status_label' => $shipment->status->label(),
                'cod_amount' => (string) $shipment->cod_amount,
                'shipped_at' => $shipment->shipped_at->toIso8601String(),
                'delivered_at' => $shipment->delivered_at?->toIso8601String(),
                'returned_at' => $shipment->returned_at?->toIso8601String(),
                'events' => $shipment->events->map(fn (ShipmentEvent $e) => [
                    'id' => $e->id,
                    'status' => $e->status->value,
                    'status_label' => $e->status->label(),
                    'note' => $e->note,
                    'occurred_at' => $e->occurred_at->toIso8601String(),
                    'recorded_at' => $e->created_at->toIso8601String(),
                    'recorded_by' => $e->created_by === null ? null : ['id' => $e->created_by, 'name' => $names[$e->created_by] ?? null],
                ])->values()->all(),
            ],
            'cod_remittance' => $this->remittanceOf($order),
            // BD1c: the advance delivery charge of a COD order and the Send Money payment claims (newest first).
            'advance_amount' => (string) $order->advance_amount,
            'payment_claims' => $this->claims->staff($order),
            // BD1b: the contact phone's delivery history (PhoneDeliveryReport).
            'phone_report' => $this->phoneReport->forPhone($order->contact_phone),
            // E11: what cancelling would refund (paid orders that can still be cancelled), else null.
            'cancel_refund_amount' => CancelOrder::cancellableWithRefund($order)
                ? Money::of((string) $order->paid_total, $order->currency)->minus(Money::of((string) $order->refunded_total, $order->currency))->amount()
                : null,
            'allowed_actions' => [
                // BD1c: while a TrxID the customer sent waits, staff confirm or reject it instead of confirming by reference.
                ...($canManage ? array_values(array_diff(self::allowedActions($order, $canRefund), $this->claims->hasSubmitted($order) ? ['confirm_payment'] : [])) : []),
                // E11: cancelling a paid order with a refund needs web_orders.refund only.
                ...(! $canManage && $canRefund && CancelOrder::cancellableWithRefund($order) ? ['cancel'] : []),
                // E10b: a return can be created (after the window only with override_window).
                ...($canRefund && $this->returnPolicy->blocker($order, ignoreWindow: true) === null && $this->returnPolicy->anythingLeft($order) ? ['create_return'] : []),
                // BD1b: change the order before it ships (web_orders.edit).
                ...($canEdit && OrderEditability::blocker($order) === null ? ['edit'] : []),
                // BD1c: a Send Money payment claim waits for staff (confirm or reject it).
                ...($canManage && $this->claims->hasSubmitted($order) ? ['confirm_payment_claim'] : []),
            ],
        ];
    }

    /**
     * An order as printed (E10a): `packing_slip` (no prices) or `invoice` (prices, discounts,
     * tax, totals; VAT1: `mushak`, the Mushak-6.3 block, null without the seller's BIN). Read-only.
     *
     * @param  array<string, mixed>  $organization  OrganizationDirectory::summary of the order's organization
     * @return array<string, mixed>
     */
    public function printable(Order $order, string $kind, array $organization): array
    {
        $view = $this->storefront($order);
        $invoice = $kind === 'invoice';
        $lines = $order->lines->values();

        $printed = [
            'id' => $order->id,
            'number' => $order->number,
            'placed_at' => $view['placed_at'],
            'status' => $view['status'],
            'status_label' => $view['status_label'],
            'contact' => $view['contact'],
            'shipping_address' => $view['shipping_address'],
            'payment_method' => $view['payment_method'],
            'payment_method_label' => $view['payment_method_label'],
            'payment_status' => $view['payment_status'],
            'payment_status_label' => $order->payment_status->label(),
            'shipping_method_name' => $view['shipping_method_name'],
            'courier_name' => $view['courier_name'],
            'tracking_number' => $view['tracking_number'],
            'tracking_url' => $view['tracking_url'],
            'notes' => $order->notes,
            // CF1: answers to the store's own checkout fields.
            'custom_fields' => self::customFields($order),
            'item_count' => self::quantity((string) $lines->reduce(fn (string $sum, OrderLine $l) => Decimal::add($sum, (string) $l->quantity, 3), '0')),
            'lines' => $lines->map(function (OrderLine $l) use ($invoice) {
                $line = [
                    'product_name' => $l->product_name,
                    'variant_name' => $l->variant_name,
                    'sku' => $l->sku,
                    'quantity' => self::quantity((string) $l->quantity),
                ];

                return $invoice ? $line + [
                    'unit_price' => (string) $l->unit_price,
                    'line_subtotal' => (string) $l->line_subtotal,
                    'discount_amount' => (string) $l->discount_amount,
                    'tax_rate' => Decimal::round((string) $l->tax_rate, 2),
                    'tax_amount' => (string) $l->tax_amount,
                    'line_total' => (string) $l->line_total,
                ] : $line;
            })->all(),
        ];

        if (! $invoice) {
            return $printed;
        }

        return $printed + [
            'currency' => $view['currency'],
            'prices_include_tax' => $view['prices_include_tax'],
            'subtotal' => $view['subtotal'],
            'discount_total' => $view['discount_total'],
            'tax_total' => $view['tax_total'],
            'shipping_total' => $view['shipping_total'],
            'shipping_discount' => $view['shipping_discount'],
            'cod_fee' => $view['cod_fee'],
            'promotions' => $view['promotions'],
            'coupon_code' => $view['coupon_code'],
            'total' => $view['total'],
            'paid_total' => (string) $order->paid_total,
            'on_account' => $view['on_account'],
            'balance_due' => $order->isOnAccount() ? $view['on_account']['amount'] ?? '0.00' : Decimal::sub((string) $order->total, (string) $order->paid_total, 2),
            'mushak' => $this->mushak($order, $organization),
        ];
    }

    /**
     * VAT1: the Mushak-6.3 block of a web order — the buyer is the order's contact name and
     * shipping address with the linked customer's BIN; issued when placed (the date the invoice
     * prints), in the organization's timezone. Product lines only (delivery and COD fees carry no
     * VAT). Cancelled orders keep it, marked `cancelled`.
     *
     * @param  array<string, mixed>  $organization
     * @return array<string, mixed>|null
     */
    private function mushak(Order $order, array $organization): ?array
    {
        $bin = trim((string) ($organization['tax_number'] ?? ''));
        if ($bin === '') {
            return null;
        }
        $address = $order->shippingAddress;
        $customer = $order->customer_id === null ? null : $this->customers->invoiceDetails($order->organization_id, $order->customer_id);

        return MushakInvoice::of(
            ['name' => filled($organization['legal_name'] ?? null) ? $organization['legal_name'] : (string) ($organization['name'] ?? ''), 'bin' => $bin,
                'address' => $organization['address'] ?? null],
            [
                'name' => $order->contact_name,
                'bin' => $customer['tax_number'] ?? null,
                'address' => $address === null ? null : implode(', ', array_filter(
                    [$address->address_line, $address->area, $address->district_name, trim($address->division_name.' '.$address->postcode)],
                    fn (?string $part) => $part !== null && trim($part) !== '',
                )),
            ],
            $order->number,
            $order->placed_at->setTimezone($organization['timezone'] ?? config('app.timezone'))->toIso8601String(),
            $order->lines->values()->map(fn (OrderLine $l) => [
                'description' => MushakInvoice::description($l->product_name, $l->variant_name),
                'unit' => null,
                'quantity' => (string) $l->quantity,
                'unit_price' => (string) $l->unit_price,
                'net_amount' => (string) $l->net_amount,
                'tax_rate' => (string) $l->tax_rate,
                'tax_amount' => (string) $l->tax_amount,
                'line_total' => (string) $l->line_total,
            ])->all(),
            $order->tax_mode === TaxMode::Inclusive,
            $order->cancelled_at !== null,
        );
    }

    /**
     * SHIP2: the courier's status in words, read with the courier's own provider (Steadfast's
     * `pending` is "on the way", Pathao's "booked").
     */
    private function courierStatusLabel(?string $courierId, ?string $status): ?string
    {
        if ($status === null || $status === '') {
            return null;
        }
        $provider = $courierId === null ? null : ($this->couriers->find($courierId)['provider'] ?? null);

        return CourierParcelStatus::labelOf(CourierProvider::tryFrom((string) $provider), $status);
    }

    /**
     * The tracking link of the order's shipment: the courier's template with the url-encoded
     * tracking number; null without a shipment, template or number.
     */
    public function trackingUrl(Order $order): ?string
    {
        $shipment = $order->shipment;
        if ($shipment === null || $shipment->courier_id === null || $shipment->tracking_number === null) {
            return null;
        }
        $courier = $this->couriers->find($shipment->courier_id);

        return $this->couriers->trackingUrl($courier['tracking_url_template'] ?? null, $shipment->tracking_number);
    }

    /**
     * @return array{id: string, number: string, received_at: string}|null
     */
    private function remittanceOf(Order $order): ?array
    {
        $remittanceId = CodRemittanceLine::query()->where('order_id', $order->id)->value('remittance_id');
        /** @var CodRemittance|null $remittance */
        $remittance = $remittanceId === null ? null : CodRemittance::query()->find($remittanceId);

        return $remittance === null ? null : ['id' => $remittance->id, 'number' => $remittance->number, 'received_at' => $remittance->received_at->toDateString()];
    }

    /**
     * @return array<string, mixed>
     */
    public static function row(Order $order, string $itemCount): array
    {
        return [
            'id' => $order->id,
            'number' => $order->number,
            'placed_at' => $order->placed_at->toIso8601String(),
            'status' => $order->status->value,
            'status_label' => self::statusLabel($order, $order->status),
            // BD3: `delivery` | `pickup` and the pickup point's name.
            'fulfilment' => $order->fulfilment,
            'pickup_point_name' => $order->pickup_point_name,
            'payment_status' => $order->payment_status->value,
            'payment_method' => $order->payment_method->value,
            'contact_name' => $order->contact_name,
            'contact_phone' => $order->contact_phone,
            'total' => (string) $order->total,
            'currency' => $order->currency,
            'item_count' => self::quantity($itemCount),
            // E10a board columns (expects `shippingAddress` and `shipment` loaded).
            'district' => $order->shippingAddress?->district_name,
            'courier_name' => $order->courier_name,
            'tracking_number' => $order->tracking_number,
            'shipment_status' => $order->shipment?->status->value,
            'delivered_at' => $order->delivered_at?->toIso8601String(),
            // P2a: cart checkout or landing page (the campaign is added by the list endpoint).
            'source' => $order->source,
            // BD1b: where a staff order was taken (null for shoppers' orders).
            'channel' => $order->channel,
            // BD1c: `submitted` while a Send Money payment claim waits for staff (needs `has_submitted_claim` from the query).
            'payment_claim_status' => $order->getAttribute('has_submitted_claim') ? 'submitted' : null,
        ];
    }

    /**
     * @return list<string>
     */
    public static function allowedActions(Order $order, bool $canRefund = false): array
    {
        $unpaid = $order->payment_status === PaymentStatus::Unpaid;
        $cod = $order->payment_method === OrderPaymentMethod::CashOnDelivery;
        $shipped = $order->status === OrderStatus::Shipped;
        /** @var Shipment|null $shipment */
        $shipment = $order->shipment;
        $returned = $shipped && $shipment?->status === ShipmentStatus::Returned;

        return array_keys(array_filter([
            'confirm_payment' => $unpaid && ! $cod && $order->status === OrderStatus::PendingPayment,
            // BD1b: a cash-on-delivery order held for a confirmation call.
            'confirm' => $order->status === OrderStatus::PendingConfirmation,
            'process' => $order->status === OrderStatus::Confirmed,
            // BD3: a pickup order is marked ready for pickup instead of shipped.
            'ship' => $order->status === OrderStatus::Processing && ! $order->isPickup(),
            'ready' => $order->status === OrderStatus::Processing && $order->isPickup(),
            'deliver' => $shipped && ! $returned,
            // WO4: a delivery order handed over by the store itself (no courier).
            'deliver_direct' => $order->status === OrderStatus::Processing && ! $order->isPickup(),
            // E10a: courier updates (in transit, delivered, returned) on the order's shipment.
            'add_shipment_event' => $shipped && $shipment !== null && ! $shipment->status->isFinal(),
            // SHIP1: ask the courier's API for the parcel's status now.
            'sync_courier_status' => $shipped && $shipment !== null && $shipment->consignment_id !== null && ! $shipment->status->isFinal(),
            // BD1c: also the rest of a COD order whose advance was paid.
            'record_cod_payment' => $order->payment_status->owesMoney() && $cod && ! $returned && in_array($order->status, [OrderStatus::Shipped, OrderStatus::Delivered], true),
            // E10a: a parcel returned to the sender lets the unpaid shipped order be cancelled.
            'cancel' => ($unpaid && ($order->status->canBecome(OrderStatus::Cancelled) || $returned))
                // E11: paid orders that are not delivered are cancelled with a refund (web_orders.refund).
                || ($canRefund && CancelOrder::cancellableWithRefund($order)),
            // WO1: a confirmed / processing order back to awaiting confirmation.
            'back_to_pending' => $order->status->canGoBackToPending(),
            // WD1: any order can be deleted for good (the check says what goes and what stays).
            'delete' => true,
        ]));
    }

    private function instructions(Order $order): ?string
    {
        if ($order->payment_method !== OrderPaymentMethod::BankTransfer || $order->status !== OrderStatus::PendingPayment) {
            return null;
        }
        foreach ($this->paymentMethods->all() as $method) {
            if ($method['code'] === $order->payment_method->value) {
                return $method['instructions'];
            }
        }

        return null;
    }

    private function methodLabel(OrderPaymentMethod $method): string
    {
        foreach ($this->paymentMethods->all() as $config) {
            if ($config['code'] === $method->value) {
                return $config['display_name'];
            }
        }

        return $method->label();
    }

    /**
     * "2" for whole quantities, "1.5" otherwise.
     */
    private static function quantity(string $quantity): string
    {
        $value = Decimal::round($quantity, 3);

        return str_contains($value, '.') ? rtrim(rtrim($value, '0'), '.') : $value;
    }
}
