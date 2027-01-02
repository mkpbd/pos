<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Cart\Application\Actions\ShoppingCart;
use App\Modules\Cart\Domain\CartOwner;
use App\Modules\Cart\Infrastructure\Models\Cart;
use App\Modules\Customers\Application\Actions\CustomerAddressBook;
use App\Modules\Geography\Application\Contracts\GeoDirectory;
use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\StockChange;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\OnlinePayments\Application\Contracts\CheckoutPaymentMethods;
use App\Modules\Orders\Application\Contracts\OrderPageAttribution;
use App\Modules\Orders\Application\Events\OrderPlaced;
use App\Modules\Orders\Application\Services\CheckoutQuoter;
use App\Modules\Orders\Application\Services\CodAdvancePolicy;
use App\Modules\Orders\Application\Services\CodRiskPolicy;
use App\Modules\Orders\Application\Services\OnAccountPolicy;
use App\Modules\Orders\Domain\OrderPaymentMethod;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Domain\PaymentStatus;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderAddress;
use App\Modules\Orders\Infrastructure\Models\OrderLine;
use App\Modules\Orders\Infrastructure\Models\OrderLineStock;
use App\Modules\Orders\Infrastructure\Models\OrderPromotion;
use App\Modules\Orders\Infrastructure\Models\OrderStatusChange;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Promotions\Application\Contracts\PromotionRedemptions;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\CampaignAttribution;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use App\Modules\Shipping\Application\Contracts\PickupPointDirectory;
use App\Modules\Shipping\Domain\ShippingFee;
use App\Modules\Storefront\Application\Queries\StorefrontConfig;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Throwable;

/**
 * Brief checks 13–14: placing a web order (ADR-003/004/005).
 *
 * In one transaction: lock the cart → reprice it (CheckoutQuoter) → check address, delivery
 * method, payment method and the total the shopper confirmed → number the order
 * (WEB-000001) → take the stock from the fulfilment store through the ledger
 * (`online_order`, FEFO batches, never below zero) → write the order with its line, batch,
 * address and history snapshots → mark the cart converted. Any failure rolls everything
 * back. Idempotency (one order per Idempotency-Key) is enforced by the endpoint.
 *
 * COD orders start `confirmed`; bank transfer orders start `pending_payment` and expire after
 * the method's hold hours. Guests get a one-time access token (stored hashed).
 * BD1b (CodRiskPolicy, shoppers' orders only): cash on delivery to a blocked contact or
 * delivery phone → 422 COD_NOT_AVAILABLE; the store's `cod_review` may hold a COD order as
 * `pending_confirmation` (no confirmed_at) until staff confirm it after a call.
 * BD1c: Send Money orders start `pending_payment` (the method's hold hours); the store's
 * `cod_advance` (CodAdvancePolicy) may make a shopper's COD order owe its delivery charge in
 * advance — `advance_amount`, `pending_payment` for `cod_advance_hold_hours` (no call hold).
 *
 * CT3: an order on account (OnAccountPolicy: the cart checkout of a signed-in member only)
 * starts `confirmed` and unpaid, holds its total in the member's credit limit and becomes
 * owed when it is delivered.
 *
 * Promotions (E8b): after the first repricing, the promotions with usage limits and the
 * coupon the order would use are locked (FOR UPDATE, sorted) and the cart is priced again,
 * so limits are counted under the lock; a limit reached meanwhile drops that promotion and
 * the total no longer matches → 409 TOTAL_CHANGED with a fresh preview. The order stores
 * its discounts and promotion snapshot, and one redemption per promotion is appended
 * (the coupon's use counted). An idempotent replay returns the stored answer, so nothing
 * is redeemed twice.
 *
 * E12b: the order keeps the shopper's language (`locale`, from the request's `lang`) for the
 * e-mails of E13, while every snapshot (product, delivery method, promotion and place
 * names) is taken in the base language — the order is placed in a base-language context.
 */
class PlaceOrder
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly StorefrontConfig $storefront,
        private readonly BranchDirectory $branches,
        private readonly ShoppingCart $carts,
        private readonly CheckoutQuoter $quoter,
        private readonly CheckoutPaymentMethods $payments,
        private readonly CustomerAddressBook $addresses,
        private readonly GeoDirectory $geo,
        private readonly ProductDirectory $products,
        private readonly StockLedger $stock,
        private readonly SequenceGenerator $sequences,
        private readonly PromotionRedemptions $redemptions,
        private readonly LocaleContext $locale,
        private readonly OrderPageAttribution $pages,
        // BD1b: blocked numbers and the COD confirmation-call hold.
        private readonly CodRiskPolicy $codRisk,
        // BD1c: the advance delivery charge of shoppers' COD orders.
        private readonly CodAdvancePolicy $codAdvance,
        // BD3: click & collect.
        private readonly PickupPointDirectory $pickupPoints,
        // CT3: orders on account.
        private readonly OnAccountPolicy $onAccount,
    ) {}

    /**
     * @param  array{customer_id: string, account_id: string}|null  $customer  the signed-in shopper, null for guests
     * @param  array<string, mixed>  $data  validated checkout body
     * @param  array{ip: ?string, user_agent: ?string, site_url: string, tracking_ids?: ?array<string, string>}  $client  BD1c: `tracking_ids` (ClickIds)
     * @return array{order: Order, access_token: ?string}
     *
     * @throws BusinessRuleViolation|ValidationException
     */
    public function __invoke(CartOwner $owner, ?array $customer, array $data, array $client): array
    {
        $locale = $this->locale->current();

        return $this->locale->runAs(LocaleContext::BASE, fn () => $this->place($owner, null, $customer, $data, $client, $locale));
    }

    /**
     * P2a: places an order for lines that are not in a cart (a landing page's order form) —
     * the same transaction, pricing, promotion locks, stock posting, numbering, payment and
     * notifications as the cart checkout, without touching any cart and without a coupon.
     * Unavailable or short lines → ITEMS_UNAVAILABLE (details.issues, details.preview).
     *
     * @param  list<array{variant_id: string, quantity: string}>  $lines
     * @param  array{customer_id: string, account_id: string}|null  $customer
     * @param  array<string, mixed>  $data  validated body (address inline; `source`, `attribution`)
     * @param  array{ip: ?string, user_agent: ?string, site_url: string, tracking_ids?: ?array<string, string>}  $client
     * @return array{order: Order, access_token: ?string}
     */
    public function direct(array $lines, ?array $customer, array $data, array $client): array
    {
        $locale = $this->locale->current();

        return $this->locale->runAs(LocaleContext::BASE, fn () => $this->place(null, $lines, $customer, $data, $client, $locale));
    }

    /**
     * BD1b: an order staff enter for a customer they spoke with (phone, Facebook, WhatsApp…) —
     * the direct-lines placement (same transaction, pricing, promotion locks, coupon, stock,
     * numbering, payment and notifications) with source `staff`, its `channel` and
     * `created_by`. The guest-checkout setting does not apply and no access token is issued;
     * the first history row is the staff member's ("Order entered by staff (Phone)").
     * `$data['locale']` is the language of the customer's e-mails and text messages.
     *
     * @param  list<array{variant_id: string, quantity: string}>  $lines
     * @param  array{customer_id: string, account_id: ?string}|null  $customer  the existing customer, null for a guest order
     * @param  array<string, mixed>  $data  validated body (contact, address, shipping_method_id, payment_method, channel, coupon_code, notes, expected_total, locale)
     * @return array{order: Order, access_token: null}
     */
    public function staff(array $lines, ?array $customer, array $data, string $actorId, string $siteUrl): array
    {
        $data = ['source' => Order::SOURCE_STAFF, 'created_by' => $actorId, 'attribution' => null] + $data;

        return $this->locale->runAs(LocaleContext::BASE, fn () => $this->place(null, $lines, $customer, $data, ['ip' => null, 'user_agent' => null, 'site_url' => $siteUrl], (string) $data['locale']));
    }

    /**
     * @param  list<array{variant_id: string, quantity: string}>|null  $lines  direct lines (no cart) or null
     * @param  array{customer_id: string, account_id: string}|null  $customer
     * @param  array<string, mixed>  $data
     * @param  array{ip: ?string, user_agent: ?string, site_url: string, tracking_ids?: ?array<string, string>}  $client
     * @return array{order: Order, access_token: ?string}
     */
    private function place(?CartOwner $owner, ?array $lines, ?array $customer, array $data, array $client, string $locale): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $settings = $this->storefront->settings();
        // BD1b: staff enter guest orders whatever the shop's guest-checkout setting.
        $staffId = ($data['source'] ?? null) === Order::SOURCE_STAFF ? (string) $data['created_by'] : null;
        if ($customer === null && $staffId === null && ! $settings->guest_checkout_enabled) {
            throw new BusinessRuleViolation('GUEST_CHECKOUT_DISABLED', 'Please sign in or create an account to place your order.');
        }
        // BD3: a pickup order is fulfilled from the pickup point's store.
        $pickupPointId = is_string($data['pickup_point_id'] ?? null) && $data['pickup_point_id'] !== '' ? $data['pickup_point_id'] : null;
        $store = $pickupPointId === null
            ? $this->fulfilmentStore($organizationId, $settings->fulfilment_store_id)
            : $this->pickupStore($organizationId, $pickupPointId);

        [$order, $token] = DB::transaction(function () use ($owner, $lines, $customer, $data, $client, $organizationId, $store, $locale, $staffId) {
            $customerId = $customer['customer_id'] ?? null;
            $cart = null;
            if ($owner !== null) {
                $cart = $this->carts->lockForCheckout($owner);
                if ($cart === null || ! $cart->items()->exists()) {
                    throw new BusinessRuleViolation('CART_EMPTY', 'Your cart is empty.');
                }
                $price = fn () => $this->quoter->quote($cart, $data, $customerId);
            } else {
                // BD1b: staff orders may carry a coupon code (landing pages never do).
                $price = fn () => $this->quoter->quoteLines($lines ?? [], $data, $customerId, couponCode: $data['coupon_code'] ?? null);
            }

            $quote = $this->quoteUnderPromotionLocks($price);
            $preview = $quote['preview'];
            if ($preview['issues'] !== [] || $quote['lines'] === []) {
                if ($cart === null) {
                    throw new BusinessRuleViolation('ITEMS_UNAVAILABLE', 'Sorry, this product is not available in the quantity you chose right now.', [
                        'issues' => $preview['issues'],
                        'preview' => $preview,
                    ]);
                }
                throw new BusinessRuleViolation('CART_HAS_ISSUES', 'Some products in your cart are no longer available in the quantity you chose. Please review your cart.', [
                    'cart' => $quote['cart'],
                ]);
            }

            // BD3: a pickup order has no address.
            $pickup = $quote['pickup'];
            if ($quote['pickup_error'] !== null) {
                throw ValidationException::withMessages($quote['pickup_error']);
            }
            $address = $pickup !== null ? null : $this->address($customer, $data, $quote['saved_address']);
            // BD2a: a district with delivery areas needs one of them; the order keeps its name and id.
            if ($quote['area_error'] !== null) {
                throw ValidationException::withMessages($quote['area_error']);
            }
            if ($address !== null) {
                $address['area'] = $quote['area']['name'] ?? $address['area'];
                $address['area_id'] = $quote['area']['id'] ?? null;
            }
            if ($quote['method'] === null) {
                throw new BusinessRuleViolation('SHIPPING_UNAVAILABLE', 'We do not deliver to this district with the chosen delivery method. Choose another delivery method or address.', [
                    'district_id' => $address['district_id'] ?? null,
                    'shipping_method_id' => $data['shipping_method_id'] ?? null,
                    'available_methods' => array_column($preview['shipping_methods'], 'id'),
                ]);
            }
            $method = $quote['method'];
            $paymentMethod = OrderPaymentMethod::from($data['payment_method']);
            // BD1b: shoppers' orders (not staff-entered ones) — no cash on delivery to a blocked number.
            $shopperOrder = ($data['source'] ?? Order::SOURCE_STOREFRONT) !== Order::SOURCE_STAFF;
            if ($shopperOrder && $paymentMethod === OrderPaymentMethod::CashOnDelivery) {
                $this->codRisk->ensureCodAvailable([$data['contact']['phone'] ?? null, $address['phone'] ?? null]);
            }
            $currency = $preview['currency'];
            $codFee = $paymentMethod === OrderPaymentMethod::CashOnDelivery
                ? Money::of(ShippingFee::cashOnDelivery($method['cod_allowed'], $method['cod_fee'], true), $currency)
                : Money::zero($currency);
            $total = Money::of($quote['goods_total'], $currency)->plus(Money::of($preview['shipping_total'], $currency))->plus($codFee);
            $payment = $this->payments->usable($paymentMethod->value, $total->amount(), $method['cod_allowed']);

            if (Decimal::compare(Decimal::round((string) $data['expected_total'], 2), $total->amount()) !== 0) {
                throw new BusinessRuleViolation('TOTAL_CHANGED', "The order total changed to {$total->amount()} {$currency}. Please check your order and confirm again.", [
                    'expected_total' => Decimal::round((string) $data['expected_total'], 2),
                    'total' => $total->amount(),
                    // CT3: a shopper's preview has `credit`, as the checkout's own preview does.
                    'preview' => $shopperOrder && $cart !== null ? $this->onAccount->preview($preview, $customerId) : $preview,
                ], 409);
            }

            // CT3: locks the member's credit until the order is in; last check before anything is written.
            $creditDays = $paymentMethod === OrderPaymentMethod::OnAccount
                ? $this->onAccount->authorize($cart !== null && $staffId === null ? $customerId : null, $total->amount())
                : null;

            $orderId = (string) Str::uuid7();
            $number = $this->sequences->next($organizationId, 'web_order', 'WEB-');
            $now = now();

            $changes = [];
            foreach ($quote['lines'] as $i => $line) {
                $changes[$i] = new StockChange($store['id'], $line['variant_id'], null, MovementType::OnlineOrder, $line['quantity'], allocateBatches: true);
            }
            $posted = $this->stock->post(array_values($changes), new StockReference('online_order', $orderId, $number));
            $variants = $this->products->variants($organizationId, array_column($quote['lines'], 'variant_id'));

            $costs = [];
            foreach ($quote['lines'] as $i => $line) {
                $unitCost = $posted[$i] !== null ? $posted[$i]['unit_cost'] : Decimal::round((string) ($variants[$line['variant_id']]['purchase_price'] ?? '0'), 4);
                $costs[$i] = ['unit_cost' => $unitCost, 'cost_total' => Money::ofProduct($line['quantity'], $unitCost, $currency)];
            }

            $initiation = $this->payments->initiate($paymentMethod->value, ['id' => $orderId, 'number' => $number, 'total' => $total->amount(), 'currency' => $currency]);
            $status = $initiation->awaitsPayment ? OrderStatus::PendingPayment : OrderStatus::Confirmed;
            $holdHours = (int) ($payment['settings']['hold_hours'] ?? 48);
            // BD1c: a shopper's COD order may owe the delivery charge in advance (Send Money) — instead of the call.
            $advance = $shopperOrder && $paymentMethod === OrderPaymentMethod::CashOnDelivery && $pickup === null
                ? $this->codAdvance->advanceFor((string) $data['contact']['phone'], $preview['shipping_total'], $codFee->amount(), $total->amount(), $currency)
                : null;
            if ($advance !== null) {
                $status = OrderStatus::PendingPayment;
                $holdHours = $this->codAdvance->holdHours();
            }
            // BD1b: the store may hold shoppers' cash-on-delivery orders for a confirmation call.
            if ($status === OrderStatus::Confirmed && $shopperOrder && $paymentMethod === OrderPaymentMethod::CashOnDelivery
                && $this->codRisk->holdsForReview((string) $data['contact']['phone'])) {
                $status = OrderStatus::PendingConfirmation;
            }
            $token = $customer === null && $staffId === null ? rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=') : null;

            $order = Order::query()->create([
                'id' => $orderId,
                'organization_id' => $organizationId,
                'number' => $number,
                'customer_id' => $customer['customer_id'] ?? null,
                'customer_account_id' => $customer['account_id'] ?? null,
                'branch_id' => $store['branch_id'],
                'store_id' => $store['id'],
                'status' => $status,
                'payment_status' => PaymentStatus::Unpaid,
                'payment_method' => $paymentMethod,
                'shipping_method_id' => $method['id'],
                'shipping_method_name' => $method['name'],
                'eta_min_days' => $method['eta_min_days'],
                'eta_max_days' => $method['eta_max_days'],
                // BD3: collected at a pickup point (no address, no delivery fee).
                'fulfilment' => $pickup === null ? Order::FULFILMENT_DELIVERY : Order::FULFILMENT_PICKUP,
                'pickup_point_id' => $pickup['id'] ?? null,
                'pickup_point_name' => $pickup['name'] ?? null,
                'currency' => $currency,
                'tax_mode' => $quote['tax_mode'],
                'subtotal' => $preview['subtotal'],
                'discount_total' => $preview['discount_total'],
                'tax_total' => $preview['tax_total'],
                'shipping_total' => $preview['shipping_total'],
                'shipping_discount' => $quote['shipping_discount'],
                // BD2a: the delivery fee breakdown.
                'shipping_base_fee' => $method['base_fee'],
                'shipping_area_adjustment' => $method['area_adjustment'],
                'shipping_weight_fee' => $method['weight_fee'],
                'coupon_code' => $quote['coupon_code'],
                'cod_fee' => $codFee->amount(),
                // BD1c: the advance delivery charge (0 = none).
                'advance_amount' => $advance ?? '0.00',
                'total' => $total->amount(),
                'paid_total' => '0.00',
                // CT3: the member's days to pay, counted from delivery.
                'credit_days' => $creditDays,
                'credited_total' => '0.00',
                'refunded_total' => '0.00',
                'cost_total' => array_reduce($costs, fn (Money $sum, array $c) => $sum->plus($c['cost_total']), Money::zero($currency))->amount(),
                'contact_name' => $data['contact']['name'],
                'contact_email' => $data['contact']['email'] ?? null,
                'contact_phone' => $data['contact']['phone'],
                'notes' => $data['notes'] ?? null,
                // CF1: answers to the store's own checkout fields (shop checkout only).
                'custom_fields' => $data['custom_fields'] ?? null,
                'access_token_hash' => $token === null ? null : hash('sha256', $token),
                'placed_at' => $now,
                'expires_at' => $status === OrderStatus::PendingPayment ? $now->copy()->addHours($holdHours) : null,
                'confirmed_at' => $status === OrderStatus::Confirmed ? $now : null,
                'ip' => $client['ip'],
                'user_agent' => $client['user_agent'] === null ? null : mb_substr($client['user_agent'], 0, 255),
                'locale' => $locale,
                // P2a.
                'source' => $data['source'] ?? Order::SOURCE_STOREFRONT,
                'attribution' => $this->attribution($data['attribution'] ?? null, $cart),
                // BD1b: staff-entered orders.
                'channel' => $staffId === null ? null : $data['channel'],
                'created_by' => $staffId,
                // BD1c: the shopper's ad click ids (ClickIds; never on staff orders).
                'tracking_ids' => $staffId === null ? ($client['tracking_ids'] ?? null) : null,
            ]);

            foreach ($quote['lines'] as $i => $line) {
                $orderLine = OrderLine::query()->create([
                    'organization_id' => $organizationId,
                    'order_id' => $orderId,
                    'position' => $i,
                    'product_id' => $line['product_id'],
                    'variant_id' => $line['variant_id'],
                    'product_name' => $line['product_name'],
                    'variant_name' => $line['variant_name'],
                    'product_slug' => $line['product_slug'],
                    'sku' => $line['sku'],
                    'option_values' => $line['option_values'] === [] ? null : $line['option_values'],
                    'image_url' => $line['image_url'],
                    'quantity' => $line['quantity'],
                    'unit_price' => $line['unit_price'],
                    'compare_at_price' => $line['compare_at_price'],
                    'line_subtotal' => $line['line_subtotal'],
                    'discount_amount' => $line['discount_amount'],
                    'net_amount' => $line['net_amount'],
                    'tax_rate' => $line['tax_rate'],
                    'tax_amount' => $line['tax_amount'],
                    'line_total' => $line['line_total'],
                    'unit_cost' => $costs[$i]['unit_cost'],
                    'cost_total' => $costs[$i]['cost_total']->amount(),
                    'created_at' => $now,
                ]);
                foreach ($posted[$i]['allocations'] ?? [] as $allocation) {
                    OrderLineStock::query()->create([
                        'organization_id' => $organizationId,
                        'order_line_id' => $orderLine->id,
                        'batch_id' => $allocation['batch_id'],
                        'quantity' => $allocation['quantity'],
                        'unit_cost' => $allocation['unit_cost'],
                        'movement_id' => $allocation['movement_id'],
                    ]);
                }
            }

            foreach ($quote['redemptions'] as $redemption) {
                OrderPromotion::query()->create([
                    'organization_id' => $organizationId,
                    'order_id' => $orderId,
                    'promotion_id' => $redemption['promotion_id'],
                    'name' => $redemption['name'],
                    'kind' => $redemption['kind'],
                    'amount' => $redemption['amount'],
                    'created_at' => $now,
                ]);
            }
            if ($quote['redemptions'] !== []) {
                $this->redemptions->record($orderId, $number, $customer['customer_id'] ?? null, $customer['account_id'] ?? null, $data['contact']['email'] ?? null, $quote['redemptions'], $data['contact']['phone'] ?? null);
            }

            if ($address !== null) {
                OrderAddress::query()->create($address + [
                    'organization_id' => $organizationId,
                    'order_id' => $orderId,
                    'kind' => 'shipping',
                    'email' => $data['contact']['email'] ?? null,
                    'created_at' => $now,
                ]);
            }
            OrderStatusChange::query()->create([
                'organization_id' => $organizationId,
                'order_id' => $orderId,
                'from_status' => null,
                'to_status' => $status,
                'note' => match (true) {
                    // BD1b: "Order entered by staff (Phone)".
                    $staffId !== null => 'Order entered by staff ('.(Order::CHANNELS[$data['channel']] ?? 'Other').')',
                    $status === OrderStatus::PendingConfirmation => 'Order placed — awaiting confirmation',
                    $advance !== null => 'Order placed — waiting for the advance delivery charge',
                    default => 'Order placed',
                },
                'actor_user_id' => $staffId,
                'actor_type' => $staffId === null ? 'customer' : 'staff',
                'created_at' => $now,
            ]);

            if ($cart !== null) {
                $this->carts->markConverted($cart, $orderId);
            }

            return [$order, $token];
        });

        if ($customer !== null && ($data['save_address'] ?? false) && isset($data['address'])) {
            // BD2a: an area picked from the district's list is saved by its name.
            $this->saveAddress($customer['customer_id'], ['area' => OrderAddress::query()->where('order_id', $order->id)->value('area')] + $data['address']);
        }

        try {
            event(new OrderPlaced($organizationId, $order->id, $client['site_url'], $token));
        } catch (Throwable $e) {
            // The order stands; a notification problem must not turn it into an error.
            report($e);
        }

        return ['order' => $order, 'access_token' => $token];
    }

    /**
     * B15: the order's attribution — the sanitized P2a attribution with its `builder` page, else
     * the page the cart was last added to from; a page that is not this store's is dropped.
     *
     * @param  array<string, mixed>|null  $attribution  sanitized (CampaignAttribution)
     * @return array<string, mixed>|null
     */
    private function attribution(?array $attribution, ?Cart $cart): ?array
    {
        $attribution ??= [];
        $builder = $attribution['builder'] ?? CampaignAttribution::builder($cart?->builder_attribution);
        unset($attribution['builder']);
        if (is_array($builder) && is_string($builder['document_id'] ?? null) && $this->pages->isStorePage($builder['document_id'])) {
            $attribution['builder'] = $builder;
        }

        return $attribution === [] ? null : $attribution;
    }

    /**
     * Prices the locked cart, locks the limited promotions and the coupon it would use, and
     * prices again under those locks (at most three rounds, in case the second pricing picks
     * another limited promotion).
     *
     * @param  callable(): array<string, mixed>  $price  the CheckoutQuoter call (cart or direct lines)
     * @return array<string, mixed> the CheckoutQuoter quote
     */
    private function quoteUnderPromotionLocks(callable $price): array
    {
        $quote = $price();
        $lockedPromotions = [];
        $lockedCoupons = [];
        for ($round = 0; $round < 3; $round++) {
            $promotionIds = array_values(array_diff(array_unique(array_column($quote['redemptions'], 'promotion_id')), $lockedPromotions));
            $couponIds = array_values(array_diff(array_unique(array_filter(array_column($quote['redemptions'], 'coupon_id'))), $lockedCoupons));
            if ($promotionIds === [] && $couponIds === []) {
                break;
            }
            $locked = $this->redemptions->lock($promotionIds, $couponIds[0] ?? null);
            array_push($lockedPromotions, ...$promotionIds);
            array_push($lockedCoupons, ...$couponIds);
            if (! $locked) {
                break;
            }
            $quote = $price();
        }

        return $quote;
    }

    /**
     * @return array{id: string, branch_id: string}
     */
    private function fulfilmentStore(string $organizationId, ?string $storeId): array
    {
        $store = $storeId === null ? null : $this->branches->store($storeId, $organizationId);
        if ($store === null || ! $store['is_active'] || ! $store['branch_is_active']) {
            throw new BusinessRuleViolation('CHECKOUT_UNAVAILABLE', 'Online ordering is not available right now. Please try again later.', ['reason' => 'no_fulfilment_store']);
        }

        return $store;
    }

    /**
     * BD3: the store of the pickup point a pickup order is collected from. An unknown or
     * inactive pickup point is a field error; a closed store or branch makes pickup unavailable.
     *
     * @return array{id: string, branch_id: string}
     *
     * @throws ValidationException
     */
    private function pickupStore(string $organizationId, string $pickupPointId): array
    {
        $pickup = $this->pickupPoints->find($pickupPointId);
        if ($pickup === null || ! $pickup['is_active']) {
            throw ValidationException::withMessages(['pickup_point_id' => [__('Choose one of the pickup points.')]]);
        }
        $store = $this->branches->store($pickup['store_id'], $organizationId);
        if ($store === null || ! $store['is_active'] || ! $store['branch_is_active']) {
            throw new BusinessRuleViolation('CHECKOUT_UNAVAILABLE', 'Pickup at this store is not available right now. Please choose another option.', ['reason' => 'pickup_point_closed']);
        }

        return $store;
    }

    /**
     * The delivery address snapshot: a saved address of the customer, or the inline one.
     *
     * @param  array{customer_id: string, account_id: string}|null  $customer
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>|null  $saved
     * @return array{recipient_name: string, phone: string, division_id: int, division_name: string, district_id: int, district_name: string, area: ?string, address_line: string, postcode: ?string}
     *
     * @throws ValidationException
     */
    private function address(?array $customer, array $data, ?array $saved): array
    {
        if ($customer !== null && isset($data['shipping_address_id'])) {
            if ($saved === null) {
                throw ValidationException::withMessages(['shipping_address_id' => [__('Choose one of your saved addresses.')]]);
            }

            return [
                'recipient_name' => $saved['recipient_name'],
                'phone' => $saved['phone'],
                'division_id' => $saved['division']['id'],
                'division_name' => $saved['division']['name'],
                'district_id' => $saved['district']['id'],
                'district_name' => $saved['district']['name'],
                'area' => $saved['area'],
                'address_line' => $saved['address_line'],
                'postcode' => $saved['postcode'],
            ];
        }

        $address = $data['address'];
        $districtId = (int) $address['district_id'];
        // TH1: without a division (optional or hidden at checkout) the district's own is used.
        $divisionId = isset($address['division_id']) ? (int) $address['division_id'] : ($this->geo->divisionOf($districtId) ?? 0);
        if (! $this->geo->districtInDivision($districtId, $divisionId)) {
            throw ValidationException::withMessages(['address.district_id' => [__('The district is not in the selected division.')]]);
        }
        $names = $this->geo->names([$divisionId], [$districtId]);

        return [
            'recipient_name' => $address['recipient_name'],
            'phone' => $address['phone'],
            'division_id' => $divisionId,
            'division_name' => $names['divisions'][$divisionId] ?? '',
            'district_id' => $districtId,
            'district_name' => $names['districts'][$districtId] ?? '',
            'area' => $address['area'] ?? null,
            'address_line' => $address['address_line'],
            'postcode' => $address['postcode'] ?? null,
        ];
    }

    /**
     * Adds the inline address to the customer's address book, best effort: a full address
     * book (or an address without an area, which the book requires) does not fail the order.
     *
     * @param  array<string, mixed>  $address
     */
    private function saveAddress(string $customerId, array $address): void
    {
        if (blank($address['area'] ?? null)) {
            return;
        }
        try {
            $this->addresses->create($customerId, [
                'recipient_name' => $address['recipient_name'],
                'phone' => $address['phone'],
                'division_id' => isset($address['division_id']) ? (int) $address['division_id'] : $this->geo->divisionOf((int) $address['district_id']),
                'district_id' => (int) $address['district_id'],
                'area' => $address['area'],
                'address_line' => $address['address_line'],
                'postcode' => $address['postcode'] ?? null,
            ]);
        } catch (BusinessRuleViolation|ValidationException) {
            // ADDRESS_LIMIT_REACHED or similar: the order is placed regardless.
        }
    }
}
