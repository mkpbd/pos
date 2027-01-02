<?php

namespace App\Modules\Orders\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Cart\Application\Actions\ShoppingCart;
use App\Modules\Cart\Presentation\Http\Support\CartCookie;
use App\Modules\CustomerAccounts\Infrastructure\Models\CustomerAccount;
use App\Modules\OnlinePayments\Application\Contracts\CheckoutPaymentMethods;
use App\Modules\Orders\Application\Actions\PlaceOrder;
use App\Modules\Orders\Application\Services\CheckoutPhoneCheck;
use App\Modules\Orders\Application\Services\CheckoutQuoter;
use App\Modules\Orders\Application\Services\CodAdvancePolicy;
use App\Modules\Orders\Application\Services\CodRiskPolicy;
use App\Modules\Orders\Application\Services\OnAccountPolicy;
use App\Modules\Orders\Domain\OrderPaymentMethod;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Presentation\Http\Support\CheckoutVerifiedPhones;
use App\Modules\Orders\Presentation\Http\Support\OrderPresenter;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Shared\Domain\CampaignAttribution;
use App\Modules\Shared\Domain\ClickIds;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Shipping\Application\Contracts\PickupPointDirectory;
use App\Modules\Storefront\Application\Queries\CheckoutContact;
use App\Modules\Storefront\Application\Queries\CheckoutDesignFields;
use App\Modules\Storefront\Application\Queries\StorefrontConfig;
use App\Modules\Storefront\Domain\CheckoutCustomFields;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Storefront checkout (E8a): what is possible, a live price preview, and placing the order.
 * Works for signed-in customers and, when the store allows it, guests.
 */
class StoreCheckoutController
{
    public function __construct(
        private readonly StorefrontConfig $storefront,
        private readonly ShoppingCart $carts,
        private readonly CheckoutQuoter $quoter,
        private readonly CheckoutContact $contact,
        private readonly OnAccountPolicy $onAccount,
    ) {}

    /**
     * Checkout options
     *
     * `available` is false with `reason` `no_fulfilment_store` (online ordering is switched off)
     * or `cart_empty`. `guest_checkout` false = guests must sign in. Payment instructions are
     * only shown after placing the order (`instructions_preview` is always null).
     * BD1a: `email_field` required | optional | hidden (the customer e-mail field),
     * `phone_verification` off | cod | all (which orders need the mobile number checked with an
     * SMS code first — off while SMS cannot send codes) and `phone_login` (sign-in with a code).
     * CF1: `custom_fields` — the store's own fields, `[{key, label, label_bn, type (text |
     * textarea | number | date | select), required, options}]`, answered in `custom_fields`
     * when placing the order.
     * CF2: `notes_field` optional | hidden (a hidden note is not taken when placing the order)
     * and `field_labels` `{<field>: {en?, bn?}}` — the store's names for the standard fields.
     * CT3: `payment_methods` ends with `on_account` only for a signed-in customer with a credit
     * limit, when the store switched it on.
     */
    public function options(Request $request, CheckoutPaymentMethods $payments, BranchDirectory $branches, TenantContext $tenant, PickupPointDirectory $pickupPoints): JsonResponse
    {
        $settings = $this->storefront->settings();
        $storeId = $settings->fulfilment_store_id;
        $store = $storeId === null ? null : $branches->store($storeId, $tenant->requireOrganization());
        $cart = $this->carts->find(CartCookie::owner($request));
        // BD3: the stores the order can be collected from; checkout is open when there is a
        // fulfilment store (home delivery) or a pickup point.
        $pickup = $pickupPoints->activeForStorefront();
        $delivery = $store !== null && $store['is_active'] && $store['branch_is_active'];

        $reason = match (true) {
            ! $delivery && $pickup === [] => 'no_fulfilment_store',
            $cart === null || ! $cart->items()->exists() => 'cart_empty',
            default => null,
        };

        return ApiResponse::success([
            'available' => $reason === null,
            'reason' => $reason,
            'delivery_available' => $delivery,
            'pickup_points' => $pickup,
            'guest_checkout' => $settings->guest_checkout_enabled,
            // BD1c: Send Money methods add {instructions, account_number, account_type}.
            'payment_methods' => array_map(fn (array $m) => $payments->shopperView($m) + [
                'instructions_preview' => null,
            ], array_values(array_filter([...$payments->enabled(), $this->onAccount->method($this->account()?->customer_id)]))),
            'signed_in' => $this->account() !== null,
            'email_field' => $this->contact->emailMode(),
            'phone_verification' => $this->contact->phoneVerification(),
            'phone_login' => $this->contact->phoneLogin(),
            // CF1: the store's own fields for the shopper to fill in.
            'custom_fields' => $this->contact->customFields(),
            // CF2: the delivery note and the store's names for the standard fields.
            'notes_field' => $this->contact->notesMode(),
            'field_labels' => (object) $this->contact->fieldLabels(),
        ]);
    }

    /**
     * Checkout preview
     *
     * The order as it would be placed now (same body as placing, any subset): cart lines,
     * subtotal, VAT, delivery fee (`shipping_methods` for the address's district, the chosen
     * `shipping_method_id` or null), COD fee and total. `payment_method` is null when the
     * chosen method cannot be used. `issues` are the cart's (`unavailable`, `out_of_stock`,
     * `exceeds_stock`). Errors: `CART_EMPTY`, `CHECKOUT_UNAVAILABLE`.
     * BD1a: `contact` {email?, phone?} (optional) lets per-customer promotion limits count
     * the shopper's earlier orders by e-mail and mobile number, as placing the order will.
     * BD1b: `cod_available` (bool) — false when `contact.phone`, `address.phone` or the saved
     * address's phone is a blocked number; cash on delivery is then unusable (`payment_method`
     * null, no COD fee) and placing the order with it → 422 `COD_NOT_AVAILABLE`.
     * BD1c: `cod_advance` `{amount, methods: [{code, display_name, account_number, account_type,
     * instructions}]}` when cash on delivery is priced and the store asks for the delivery
     * charge in advance (`cod_advance`; `risky` judged on the first phone given), else null.
     * BD2a: `address.area_id` (a delivery area of the district, GET store/shipping/areas) and
     * the cart's weight price the delivery; `shipping_breakdown` `{base_fee, area_adjustment,
     * weight_fee}` explains the chosen method's fee before free-over (null without a method);
     * each `shipping_methods` entry carries the same three fields. Placing the order needs
     * `address.area_id` when the district has active areas (field error `address.area_id`; for
     * a saved address whose area matches none of them, `shipping_address_id`); the order keeps
     * the area's name in `shipping_address.area` and shows `shipping_breakdown` too.
     * CT3: `credit` `{outstanding, held, credit_limit, available, overdue, pay_by, credit_days,
     * problem: overdue | limit | null}` for a signed-in customer who may buy on account, else
     * null. With a problem `on_account` is unusable (`payment_method` null).
     */
    public function preview(Request $request, BranchDirectory $branches, TenantContext $tenant, CodRiskPolicy $codRisk, CodAdvancePolicy $codAdvance): JsonResponse
    {
        $data = $request->validate([
            'contact' => ['sometimes', 'nullable', 'array'],
            'contact.email' => ['sometimes', 'nullable', 'string', 'max:255'],
            'contact.phone' => ['sometimes', 'nullable', 'string', 'max:30'],
            'shipping_address_id' => ['sometimes', 'nullable', 'uuid'],
            'address' => ['sometimes', 'nullable', 'array'],
            'address.division_id' => ['sometimes', 'nullable', 'integer'],
            'address.district_id' => ['sometimes', 'nullable', 'integer'],
            // BD2a: the delivery area (prices the delivery).
            'address.area_id' => ['sometimes', 'nullable', 'uuid'],
            'address.phone' => ['sometimes', 'nullable', 'string', 'max:30'],
            'shipping_method_id' => ['sometimes', 'nullable', 'uuid'],
            // BD3: a pickup point instead of an address.
            'pickup_point_id' => ['sometimes', 'nullable', 'uuid'],
            'payment_method' => ['sometimes', 'nullable', 'string', 'max:30'],
        ]);
        if ($this->contact->emailMode() === 'hidden') {
            unset($data['contact']['email']);
        }

        $storeId = $this->storefront->settings()->fulfilment_store_id;
        $store = $storeId === null ? null : $branches->store($storeId, $tenant->requireOrganization());
        if (! filled($data['pickup_point_id'] ?? null) && ($store === null || ! $store['is_active'] || ! $store['branch_is_active'])) {
            throw new BusinessRuleViolation('CHECKOUT_UNAVAILABLE', 'Online ordering is not available right now. Please try again later.', ['reason' => 'no_fulfilment_store']);
        }
        $cart = $this->carts->find(CartCookie::owner($request));
        if ($cart === null || ! $cart->items()->exists()) {
            throw new BusinessRuleViolation('CART_EMPTY', 'Your cart is empty.');
        }

        $quote = $this->quoter->quote($cart, $data, $this->account()?->customer_id, autoPickMethod: true);

        // BD1b: `cod_available` false when the contact, delivery or saved-address phone is blocked.
        $phones = [$data['contact']['phone'] ?? null, $data['address']['phone'] ?? null, $quote['saved_address']['phone'] ?? null];

        // BD1c: `cod_advance` — the advance delivery charge cash on delivery would owe.
        $preview = $codAdvance->preview($codRisk->preview($quote['preview'], $phones), $phones);

        return ApiResponse::success($this->onAccount->preview($preview, $this->account()?->customer_id));
    }

    /**
     * Place the order
     *
     * Header `Idempotency-Key` required (one per attempt; a retry with the same key returns
     * the first answer). `expected_total` is the total the shopper confirmed: if the server
     * total differs → 409 `TOTAL_CHANGED` with `details.preview`. Customers send
     * `shipping_address_id` or `address` (+ `save_address`); guests send `address`.
     * Phones: Bangladeshi mobile numbers (stored as 01XXXXXXXXX).
     *
     * 201 `{order, access_token}` — the token (guests only; null for customers) opens
     * `/order/{number}?token=…`; it is shown only here and in the confirmation e-mail.
     * Errors: `CART_EMPTY`, `CART_HAS_ISSUES` (details.cart), `CHECKOUT_UNAVAILABLE`,
     * `SHIPPING_UNAVAILABLE`, `PAYMENT_METHOD_UNAVAILABLE`, `INSUFFICIENT_STOCK`,
     * `GUEST_CHECKOUT_DISABLED`, `TOTAL_CHANGED` (409), field errors; BD1b: `COD_NOT_AVAILABLE`
     * (cash on delivery to a blocked number). A COD order may start `pending_confirmation`
     * (the store's `cod_review`: staff call to confirm it).
     *
     * CT3: `payment_method` `on_account` needs a signed-in customer whose credit allows the
     * total: `CREDIT_NOT_AVAILABLE`, `CREDIT_OVERDUE` (details.overdue, pay_by),
     * `CREDIT_LIMIT_EXCEEDED` (details.available).
     *
     * P2a: `attribution` (optional) — the campaign the shopper came from (UTM parameters,
     * short link, first landing path, referrer host); sanitized and stored on the order.
     *
     * BD1a: `contact.email` follows the store's `email_field` — required, optional (null or
     * omitted) or hidden (ignored, stored null). When the store checks phones
     * (`phone_verification` `all`, or `cod` with cash on delivery) `contact.phone` must be the
     * signed-in account's verified number or one checked with `checkout/phone/verify` in this
     * session (2 hours), else 422 `PHONE_NOT_VERIFIED` (`details.phone`).
     *
     * CF1: `custom_fields` `{key: value}` — answers to the store's own fields (checkout options
     * `custom_fields`): a required one left empty, or a value that does not fit its type
     * (number, date `YYYY-MM-DD`, one of a select's options, text ≤ 255, textarea ≤ 1000), is a
     * field error `custom_fields.<key>`; keys the store does not have are ignored. The order
     * keeps `[{key, label, type, value}]` with the labels of the time.
     *
     * CB3: `checkout_design` `{version, fields: {element id: value}}` — answers to the inputs of
     * its own the store put on its checkout design, checked against the published design (errors
     * `checkout_design.fields.<element id>`) and kept with the ones above. `version` is the design
     * the shopper saw (`document.version` of the checkout template); required inputs count only
     * when it is the one online now.
     */
    public function place(Request $request, PlaceOrder $place, OrderPresenter $presenter, CheckoutPhoneCheck $phoneCheck, CheckoutDesignFields $designFields, TenantContext $tenant): JsonResponse
    {
        $account = $this->account();
        foreach (['contact.phone', 'address.phone'] as $field) {
            $phone = $request->input($field);
            if (is_string($phone) && trim($phone) !== '') {
                $request->merge([explode('.', $field)[0] => array_replace((array) $request->input(explode('.', $field)[0]), ['phone' => BangladeshMobile::normalize($phone) ?? $phone])]);
            }
        }

        $useSaved = $account !== null && filled($request->input('shipping_address_id'));
        // BD3: a pickup order needs neither an address nor a delivery method.
        $pickup = filled($request->input('pickup_point_id'));
        $addressRule = $useSaved || $pickup ? 'sometimes' : 'required';
        $mobile = ['string', 'regex:'.BangladeshMobile::PATTERN];
        $emailMode = $this->contact->emailMode();
        $data = $request->validate([
            'contact' => ['required', 'array'],
            'contact.name' => ['required', 'string', 'max:120'],
            'contact.email' => match ($emailMode) {
                'required' => ['required', 'string', 'email', 'max:255'],
                'hidden' => ['sometimes'],
                default => ['sometimes', 'nullable', 'string', 'email', 'max:255'],
            },
            'contact.phone' => ['required', ...$mobile],
            'shipping_address_id' => [$account === null ? 'prohibited' : 'sometimes', 'nullable', 'uuid'],
            'address' => [$addressRule, 'array'],
            'address.recipient_name' => [$addressRule, 'string', 'max:120'],
            'address.phone' => [$addressRule, ...$mobile],
            // TH1: unless the store requires it, the division may be left out (taken from the district).
            'address.division_id' => [$this->contact->divisionMode() === 'required' ? $addressRule : 'sometimes', 'nullable', 'integer', 'exists:geo_divisions,id'],
            'address.district_id' => [$addressRule, 'integer', 'exists:geo_districts,id'],
            'address.area' => ['sometimes', 'nullable', 'string', 'max:100'],
            // BD2a: a delivery area of the district — required when the district has active areas.
            'address.area_id' => ['sometimes', 'nullable', 'uuid'],
            'address.address_line' => [$addressRule, 'string', 'max:255'],
            'address.postcode' => ['sometimes', 'nullable', 'string', 'regex:/^\d{4}$/'],
            'save_address' => ['sometimes', 'boolean'],
            'shipping_method_id' => [$pickup ? 'sometimes' : 'required', 'nullable', 'uuid'],
            'pickup_point_id' => ['sometimes', 'nullable', 'uuid'],
            'payment_method' => ['required', 'string', Rule::in(OrderPaymentMethod::values())],
            'notes' => ['sometimes', 'nullable', 'string', 'max:500'],
            // CF1: checked against the store's fields below.
            'custom_fields' => ['sometimes', 'nullable', 'array'],
            // CB3: checked against the published checkout design below.
            'checkout_design' => ['sometimes', 'nullable', 'array'],
            'expected_total' => ['required', 'numeric', 'min:0', 'decimal:0,2'],
            // P2a: campaign attribution (sanitized; invalid parts dropped, never an error).
            'attribution' => ['sometimes', 'nullable'],
        ], [
            'contact.phone.regex' => 'Enter a Bangladeshi mobile number, e.g. 01712345678.',
            'address.phone.regex' => 'Enter a Bangladeshi mobile number, e.g. 01712345678.',
        ]);
        if ($useSaved || $pickup) {
            unset($data['address']);
        }
        if ($pickup) {
            unset($data['shipping_method_id'], $data['shipping_address_id']);
        }
        $email = $emailMode === 'hidden' || ! is_string($data['contact']['email'] ?? null) ? '' : trim($data['contact']['email']);
        $data['contact'] = ['name' => trim($data['contact']['name']), 'email' => $email === '' ? null : $email, 'phone' => trim($data['contact']['phone'])];
        $data['save_address'] = $request->boolean('save_address');
        // CF2: a hidden delivery note is not taken from the request.
        $data['notes'] = $this->contact->notesMode() !== 'hidden' && filled($data['notes'] ?? null) ? trim($data['notes']) : null;
        // CF1: the answers to the store's own fields, with their labels of today.
        [$answers, $errors] = CheckoutCustomFields::answers($this->contact->customFields(), $data['custom_fields'] ?? null);
        // CB3: and to the inputs of the published checkout design.
        [$designAnswers, $designErrors] = $designFields->answers($data['checkout_design'] ?? null);
        unset($data['checkout_design']);
        $answers = [...$answers, ...$designAnswers];
        $errors += $designErrors;
        if ($errors !== []) {
            throw ValidationException::withMessages(array_map(fn (string $message) => [$message], $errors));
        }
        $data['custom_fields'] = $answers === [] ? null : $answers;
        $data['attribution'] = CampaignAttribution::sanitize($data['attribution'] ?? null);
        $data['source'] = Order::SOURCE_STOREFRONT;
        foreach (['recipient_name', 'area', 'address_line', 'postcode'] as $key) {
            if (isset($data['address'][$key]) && is_string($data['address'][$key])) {
                $data['address'][$key] = trim($data['address'][$key]) === '' ? null : trim($data['address'][$key]);
            }
        }
        // TH1: a hidden field is not taken from the request.
        if (isset($data['address']) && $this->contact->postcodeMode() === 'hidden') {
            $data['address']['postcode'] = null;
        }
        if (isset($data['address']) && $this->contact->divisionMode() === 'hidden') {
            $data['address']['division_id'] = null;
        }

        // BD1a: before any stock or locking work.
        $phoneCheck->ensure($data['contact']['phone'], $data['payment_method'], fn () => CheckoutVerifiedPhones::forShopper($request, $tenant->requireOrganization(), $account));

        $result = $place(
            CartCookie::owner($request),
            $account === null ? null : ['customer_id' => $account->customer_id, 'account_id' => $account->id],
            $data,
            // BD1c: the ad click ids (pixel cookies, click ids of the attribution).
            ['ip' => $request->ip(), 'user_agent' => $request->userAgent(), 'site_url' => $request->getSchemeAndHttpHost(),
                'tracking_ids' => ClickIds::collect($request->cookies->all(), $request->input('attribution'), (int) now()->getTimestampMs())],
        );

        $response = ApiResponse::created([
            'order' => $presenter->storefront($result['order']),
            'access_token' => $result['access_token'],
        ]);

        return $account === null ? $response->withCookie(CartCookie::forget($request)) : $response;
    }

    private function account(): ?CustomerAccount
    {
        $account = Auth::guard('customer')->user();

        return $account instanceof CustomerAccount ? $account : null;
    }
}
