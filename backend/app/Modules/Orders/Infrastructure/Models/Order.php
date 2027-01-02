<?php

namespace App\Modules\Orders\Infrastructure\Models;

use App\Modules\Orders\Domain\OrderPaymentMethod;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Domain\PaymentStatus;
use App\Modules\Sales\Domain\TaxMode;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use LogicException;

/**
 * A web order. Amounts and lines never change after placement; the header records the
 * workflow (status, payment, shipping details, cancellation).
 *
 * @property string $id
 * @property string $organization_id
 * @property string $number
 * @property ?string $customer_id
 * @property ?string $customer_account_id
 * @property string $branch_id
 * @property string $store_id
 * @property OrderStatus $status
 * @property PaymentStatus $payment_status
 * @property OrderPaymentMethod $payment_method
 * @property ?string $shipping_method_id
 * @property string $shipping_method_name
 * @property ?int $eta_min_days
 * @property ?int $eta_max_days
 * @property string $currency
 * @property TaxMode $tax_mode
 * @property string $subtotal
 * @property string $discount_total
 * @property string $tax_total
 * @property string $shipping_total
 * @property string $shipping_discount
 * @property ?string $coupon_code
 * @property string $cod_fee
 * @property string $total
 * @property string $paid_total
 * @property string $refunded_total refunds booked on returns (E10b)
 * @property string $cost_total
 * @property string $contact_name
 * @property ?string $contact_email null for landing page orders placed without one (P2a)
 * @property string $contact_phone
 * @property string $source storefront | landing_page (P2a) | staff (BD1b)
 * @property ?string $channel BD1b: where a staff order was taken (CHANNELS), null otherwise
 * @property ?string $created_by BD1b: the staff member who entered the order
 * @property int $revision BD1b: version of the contents (1 at placement, + 1 per edit)
 * @property ?array<string, string> $attribution campaign attribution (P2a, CampaignAttribution)
 * @property ?string $notes
 * @property ?string $access_token_hash
 * @property ?string $courier_name
 * @property ?string $tracking_number
 * @property CarbonImmutable $placed_at
 * @property ?CarbonImmutable $expires_at
 * @property ?CarbonImmutable $confirmed_at
 * @property ?CarbonImmutable $shipped_at
 * @property ?CarbonImmutable $delivered_at
 * @property ?CarbonImmutable $cancelled_at
 * @property ?string $cancelled_by
 * @property ?string $cancel_reason
 * @property ?string $ip
 * @property ?string $user_agent
 * @property string $advance_amount BD1c: what a COD order pays in advance by Send Money (0 = nothing)
 * @property ?array<string, string> $tracking_ids BD1c: {fbp?, fbc?, ttp?, ttclid?, gclid?} (ClickIds), null when none
 * @property ?string $shipping_base_fee BD2a: the delivery method's fee before free_over / promotions (null before BD2a)
 * @property ?string $shipping_area_adjustment BD2a: the delivery area's part of it
 * @property ?string $shipping_weight_fee BD2a: the extra-weight part of it
 * @property string $fulfilment BD3: delivery | pickup
 * @property ?string $pickup_point_id BD3: the pickup point of a pickup order
 * @property ?string $pickup_point_name BD3: its name at placement
 * @property ?CarbonImmutable $ready_at BD3: when a pickup order became ready for pickup
 * @property ?list<array{key: string, label: string, type: string, value: string}> $custom_fields CF1: answers to the store's own checkout fields
 * @property ?int $credit_days CT3: an order on account — the member's days to pay when they ordered
 * @property ?CarbonImmutable $due_date CT3: the day it must be paid by, set at delivery
 * @property string $credited_total CT3: what returns took off its due
 * @property-read ?Shipment $shipment
 */
#[Fillable([
    'id', 'organization_id', 'number', 'customer_id', 'customer_account_id', 'branch_id', 'store_id', 'status',
    'payment_status', 'payment_method', 'shipping_method_id', 'shipping_method_name', 'eta_min_days', 'eta_max_days',
    'currency', 'tax_mode', 'subtotal', 'discount_total', 'tax_total', 'shipping_total', 'shipping_discount', 'coupon_code', 'cod_fee', 'total', 'paid_total', 'refunded_total', 'cost_total',
    'contact_name', 'contact_email', 'contact_phone', 'notes', 'access_token_hash', 'courier_name', 'tracking_number',
    'placed_at', 'expires_at', 'confirmed_at', 'shipped_at', 'delivered_at', 'cancelled_at', 'cancelled_by',
    'cancel_reason', 'ip', 'user_agent', 'locale', 'source', 'attribution',
    // BD1b.
    'channel', 'created_by', 'revision',
    // BD1c: the advance delivery charge of a cash-on-delivery order.
    'advance_amount',
    // BD1c: ad click ids for the Conversions API.
    'tracking_ids',
    // BD2a: the delivery fee breakdown.
    'shipping_base_fee', 'shipping_area_adjustment', 'shipping_weight_fee',
    // BD3: click & collect.
    'fulfilment', 'pickup_point_id', 'pickup_point_name', 'ready_at',
    // CF1.
    'custom_fields',
    // CT3: bought on credit.
    'credit_days', 'due_date', 'credited_total',
])]
class Order extends Model
{
    use BelongsToOrganization, HasUuids;

    /** P2a: placed through the cart checkout. */
    public const SOURCE_STOREFRONT = 'storefront';

    /** P2a: placed through a landing page's order form. */
    public const SOURCE_LANDING_PAGE = 'landing_page';

    /** BD1b: entered by staff (an order taken by phone, Facebook, WhatsApp…). */
    public const SOURCE_STAFF = 'staff';

    public const SOURCES = [self::SOURCE_STOREFRONT, self::SOURCE_LANDING_PAGE, self::SOURCE_STAFF];

    /** BD3: delivered to an address. */
    public const FULFILMENT_DELIVERY = 'delivery';

    /** BD3: collected at a pickup point (click & collect). */
    public const FULFILMENT_PICKUP = 'pickup';

    /** BD1b: where a staff order was taken, with its label. */
    public const CHANNELS = [
        'phone' => 'Phone', 'facebook' => 'Facebook', 'whatsapp' => 'WhatsApp', 'instagram' => 'Instagram', 'walk_in' => 'Walk-in', 'other' => 'Other',
    ];

    /** What the workflow may change after placement. */
    private const MUTABLE = [
        'status', 'payment_status', 'paid_total', 'refunded_total', 'shipping_method_id', 'courier_name', 'tracking_number', 'expires_at',
        'confirmed_at', 'shipped_at', 'delivered_at', 'cancelled_at', 'cancelled_by', 'cancel_reason', 'updated_at',
        // BD3.
        'ready_at',
        // CT3.
        'due_date', 'credited_total',
    ];

    /** BD1b: the contents an order edit (EditOrder, inside Order::revising) may replace too. */
    private const REVISABLE = [
        'subtotal', 'discount_total', 'tax_total', 'shipping_total', 'shipping_discount', 'coupon_code', 'cod_fee', 'total', 'cost_total',
        'contact_name', 'contact_email', 'contact_phone', 'notes', 'shipping_method_name', 'eta_min_days', 'eta_max_days', 'revision',
        // BD2a.
        'shipping_base_fee', 'shipping_area_adjustment', 'shipping_weight_fee',
    ];

    private static bool $revising = false;

    /**
     * WS-01: orders fulfilled from these branches (the store's branch, or the pickup point's);
     * null = every branch, no filter.
     *
     * @param  Builder<self>  $query
     * @param  list<string>|null  $branchIds
     */
    public function scopeInBranches(Builder $query, ?array $branchIds): void
    {
        if ($branchIds !== null) {
            $query->whereIn($query->qualifyColumn('branch_id'), $branchIds);
        }
    }

    /** BD3: collected at a pickup point rather than delivered. */
    public function isPickup(): bool
    {
        return $this->fulfilment === self::FULFILMENT_PICKUP;
    }

    /** CT3: bought on credit: owed from delivery, paid later with the customer's other dues. */
    public function isOnAccount(): bool
    {
        return $this->payment_method === OrderPaymentMethod::OnAccount;
    }

    protected function casts(): array
    {
        return [
            'status' => OrderStatus::class,
            'payment_status' => PaymentStatus::class,
            'payment_method' => OrderPaymentMethod::class,
            'tax_mode' => TaxMode::class,
            'eta_min_days' => 'integer',
            'eta_max_days' => 'integer',
            'revision' => 'integer',
            'advance_amount' => 'decimal:2',
            'subtotal' => 'decimal:2',
            'discount_total' => 'decimal:2',
            'tax_total' => 'decimal:2',
            'shipping_total' => 'decimal:2',
            'shipping_discount' => 'decimal:2',
            'shipping_base_fee' => 'decimal:2',
            'shipping_area_adjustment' => 'decimal:2',
            'shipping_weight_fee' => 'decimal:2',
            'cod_fee' => 'decimal:2',
            'total' => 'decimal:2',
            'paid_total' => 'decimal:2',
            'refunded_total' => 'decimal:2',
            'credited_total' => 'decimal:2',
            'credit_days' => 'integer',
            'due_date' => 'immutable_date',
            'cost_total' => 'decimal:2',
            'attribution' => 'array',
            'custom_fields' => 'array',
            'tracking_ids' => 'array',
            'placed_at' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
            'confirmed_at' => 'immutable_datetime',
            'shipped_at' => 'immutable_datetime',
            'ready_at' => 'immutable_datetime',
            'delivered_at' => 'immutable_datetime',
            'cancelled_at' => 'immutable_datetime',
            'created_at' => 'immutable_datetime',
            'updated_at' => 'immutable_datetime',
        ];
    }

    protected static function booted(): void
    {
        static::updating(function (Order $order) {
            $allowed = self::$revising ? [...self::MUTABLE, ...self::REVISABLE] : self::MUTABLE;
            if (array_diff(array_keys($order->getDirty()), $allowed) !== []) {
                throw new LogicException('Placed orders keep their contents; only the workflow columns change.');
            }
        });
        static::deleting(fn () => throw new LogicException('Orders cannot be deleted.'));
    }

    /**
     * BD1b: runs an order edit — inside `$edit` the order's contents (amounts, contact, notes,
     * delivery method, revision; never its number, customer, payment method or store) may be
     * replaced too. Only EditOrder calls this, inside its transaction.
     *
     * @template T
     *
     * @param  \Closure(): T  $edit
     * @return T
     */
    public static function revising(\Closure $edit): mixed
    {
        $previous = self::$revising;
        self::$revising = true;
        try {
            return $edit();
        } finally {
            self::$revising = $previous;
        }
    }

    /**
     * @return HasMany<OrderLine, $this>
     */
    public function lines(): HasMany
    {
        return $this->hasMany(OrderLine::class)->orderBy('position');
    }

    /**
     * @return HasOne<OrderAddress, $this>
     */
    public function shippingAddress(): HasOne
    {
        return $this->hasOne(OrderAddress::class)->where('kind', 'shipping');
    }

    /**
     * @return HasMany<OrderPromotion, $this>
     */
    public function promotions(): HasMany
    {
        return $this->hasMany(OrderPromotion::class)->orderBy('created_at')->orderBy('id');
    }

    /**
     * The parcel handed to a courier (E10a; orders shipped before E10a have none).
     *
     * @return HasOne<Shipment, $this>
     */
    public function shipment(): HasOne
    {
        return $this->hasOne(Shipment::class);
    }

    /**
     * Online returns of the order (E10b), oldest first.
     *
     * @return HasMany<OrderReturn, $this>
     */
    public function returns(): HasMany
    {
        return $this->hasMany(OrderReturn::class)->orderBy('created_at')->orderBy('id');
    }

    /**
     * BD1c: the shopper's Send Money payment claims (no order: query sorts as needed).
     *
     * @return HasMany<OrderPaymentClaim, $this>
     */
    public function paymentClaims(): HasMany
    {
        return $this->hasMany(OrderPaymentClaim::class);
    }

    /**
     * @return HasMany<OrderStatusChange, $this>
     */
    public function history(): HasMany
    {
        return $this->hasMany(OrderStatusChange::class)->orderBy('created_at')->orderBy('id');
    }

    /**
     * WO3: staff notes, newest first (internal; the shopper never sees them).
     *
     * @return HasMany<OrderNote, $this>
     */
    public function staffNotes(): HasMany
    {
        return $this->hasMany(OrderNote::class)->orderByDesc('created_at')->orderByDesc('id');
    }
}
