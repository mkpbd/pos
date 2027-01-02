<?php

namespace App\Modules\Shared\Tests\Feature;

use App\Modules\Organizations\Presentation\Http\Middleware\EnsurePlatformAdmin;
use Illuminate\Auth\Middleware\Authenticate;
use Illuminate\Auth\Middleware\Authorize;
use Illuminate\Routing\Route;
use Illuminate\Routing\Router;
use Tests\TestCase;

/**
 * H2a: a permanent guard on every `api/*` route. A route passes when
 *  - staff routes: `auth:sanctum` and an authorization middleware (`can:…` or `platform`);
 *  - shopper routes: `auth:customer` (the guard confines them to the signed-in shopper's own data);
 *  - anything else is listed below with the reason it may skip that rule — either public
 *    (no sign-in) or staff routes whose controller authorizes itself (several permissions, a
 *    per-type or per-record check, or the user's own data).
 * A new route without guards fails here until it gets them or a reasoned entry; an entry that
 * no longer matches a route (or no longer needs the exemption) fails too, so the lists stay exact.
 */
class RouteGuardsTest extends TestCase
{
    /** Routes without sign-in. */
    private const PUBLIC = [
        'Staff sign-in, registration and password reset: the credentials are the guard (throttle:auth)' => [
            'POST api/v1/auth/login', 'POST api/v1/auth/two-factor-challenge', 'POST api/v1/auth/tokens',
            'POST api/v1/auth/register', 'POST api/v1/auth/forgot-password', 'POST api/v1/auth/reset-password',
        ],
        'Till PIN sign-in: a registered till cookie plus the PIN with its lockout (throttle:till-pin / pos-terminal)' => [
            'POST api/v1/auth/pin', 'GET api/v1/pos/terminal',
        ],
        'Sign-in page options, health check and the public demo gallery (no tenant data)' => [
            'GET api/v1/auth/options', 'GET api/v1/health', 'GET api/v1/demo-stores',
        ],
        'OPS1: an uptime monitor outside the server cannot sign in; answers only ok or fail for the scheduler and the queue worker' => [
            'GET api/v1/health/jobs',
        ],
        'Facebook connect browser navigation: the controller requires the staff web session and social.manage' => [
            'GET api/v1/social/meta/connect', 'GET api/v1/social/meta/callback',
        ],
        'Shopper sign-in, registration, SMS codes and password reset (throttle:customer-auth; OTP limits in OtpCodes)' => [
            'POST api/v1/store/account/login', 'POST api/v1/store/account/register', 'POST api/v1/store/account/logout',
            'GET api/v1/store/account/me', 'POST api/v1/store/account/forgot-password', 'POST api/v1/store/account/reset-password',
            'POST api/v1/store/account/verify-email', 'POST api/v1/store/account/otp/send', 'POST api/v1/store/account/otp/login',
            'POST api/v1/store/account/otp/register',
        ],
        'Public storefront catalog and content, read-only (organization from the host)' => [
            'GET api/v1/store/bootstrap', 'GET api/v1/store/homepage', 'GET api/v1/store/shop-groups', 'GET api/v1/store/products', 'GET api/v1/store/products/{slug}',
            'GET api/v1/store/products/{slug}/related', 'GET api/v1/store/products/{slug}/reviews', 'GET api/v1/store/products/{slug}/questions',
            'GET api/v1/store/categories', 'GET api/v1/store/categories/{slug}', 'GET api/v1/store/brands', 'GET api/v1/store/brands/{slug}',
            'GET api/v1/store/search/suggest', 'GET api/v1/store/blog', 'GET api/v1/store/blog/categories', 'GET api/v1/store/blog/{slug}',
            'GET api/v1/store/pages/{slug}', 'GET api/v1/store/faq', 'GET api/v1/store/redirects/resolve',
            'GET api/v1/store/builder/pages/{slug}', 'GET api/v1/store/builder/popups', 'GET api/v1/store/builder/templates/{template}',
            'GET api/v1/store/geo/divisions', 'GET api/v1/store/geo/districts', 'GET api/v1/store/geo/thanas', 'GET api/v1/store/shipping/areas',
            'GET api/v1/store/shipping-methods',
        ],
        'Guest cart and checkout: scoped to the storefront session (idempotent, throttle:checkout)' => [
            'GET api/v1/store/cart', 'DELETE api/v1/store/cart', 'POST api/v1/store/cart/items', 'PATCH api/v1/store/cart/items/{itemId}',
            'DELETE api/v1/store/cart/items/{itemId}', 'POST api/v1/store/cart/coupon', 'DELETE api/v1/store/cart/coupon',
            'GET api/v1/store/checkout/options', 'POST api/v1/store/checkout/preview', 'POST api/v1/store/checkout',
            'POST api/v1/store/checkout/direct/preview', 'POST api/v1/store/checkout/direct',
            'POST api/v1/store/checkout/phone/send', 'POST api/v1/store/checkout/phone/verify',
        ],
        'Guest order page, tracking and payment claim: the owner, the guest token or the order number plus its mobile number' => [
            'GET api/v1/store/orders/{number}', 'GET api/v1/store/orders/track', 'POST api/v1/store/orders/{number}/payment-claims',
        ],
        'Public digital receipt: 40-character random token (throttle:receipt-view)' => [
            'GET api/v1/store/receipts/{token}',
        ],
        'Shopper submissions: newsletter (confirm / unsubscribe by token or signed link), contact, forms, questions, back-in-stock, assistant' => [
            'POST api/v1/store/newsletter', 'POST api/v1/store/newsletter/confirm', 'POST api/v1/store/newsletter/unsubscribe',
            'POST api/v1/store/newsletter/unsubscribe/{subscriber}', 'POST api/v1/store/contact', 'POST api/v1/store/forms/{document}/{element}',
            'POST api/v1/store/products/{slug}/questions', 'POST api/v1/store/products/{slug}/notify',
            'GET api/v1/store/assistant/conversations/current', 'POST api/v1/store/assistant/messages',
        ],
        'LC1b: a picture of a live chat: the signed address given with its message, for a day or two (signed:relative; throttle:live-chat-pictures)' => [
            'GET api/v1/live-chat-pictures/{message}',
        ],
        "LC1a: a shopper's live chat: the browser's random token, or the signed-in shopper's own (throttle:live-chat / live-chat-poll)" => [
            'GET api/v1/store/live-chat', 'POST api/v1/store/live-chat/messages',
        ],
        'Storefront visit and insight beacons (write-only, throttled)' => [
            'POST api/v1/store/visits', 'POST api/v1/store/insights/events',
        ],
        "SHIP1: courier status webhooks: the courier's webhook token, compared in constant time, never an unset one (CourierGateway::webhookOrganization; throttle 120/min)" => [
            'POST api/v1/courier-webhooks/{courierId}',
        ],
    ];

    /** Staff routes (`auth:sanctum`) without an authorization middleware. */
    private const CONTROLLER_AUTHORIZED = [
        "The signed-in user's own account, sessions, tokens, two-factor, PIN, language and notifications" => [
            'PATCH api/v1/profile/locale',
            'GET api/v1/auth/me', 'POST api/v1/auth/logout', 'PUT api/v1/auth/password', 'GET api/v1/auth/login-activity',
            'GET api/v1/auth/tokens', 'DELETE api/v1/auth/tokens/{tokenId}', 'GET api/v1/auth/two-factor', 'DELETE api/v1/auth/two-factor',
            'POST api/v1/auth/two-factor/setup', 'POST api/v1/auth/two-factor/confirm', 'POST api/v1/auth/two-factor/recovery-codes',
            'POST api/v1/auth/pin/verify', 'PUT api/v1/profile/pin', 'DELETE api/v1/profile/pin',
            'GET api/v1/notifications', 'GET api/v1/notifications/unread-count', 'POST api/v1/notifications/read-all',
            'POST api/v1/notifications/{notificationId}/read',
        ],
        'Reference data any staff user needs for addresses (divisions, districts, thanas)' => [
            'GET api/v1/geography/divisions', 'GET api/v1/geography/districts', 'GET api/v1/geography/thanas',
        ],
        "U1: the published look of one of the application's own pages, drawn for every staff user (layout and words, no records)" => [
            'GET api/v1/app-designs/{page}',
        ],
        'Imports: each import type needs its own permission (ImportController / StartImport::requireHandler)' => [
            'GET api/v1/imports/types', 'GET api/v1/imports/templates/{type}', 'GET api/v1/imports', 'POST api/v1/imports',
            'GET api/v1/imports/{import}', 'GET api/v1/imports/{import}/errors.csv', 'POST api/v1/imports/{import}/run',
            'POST api/v1/imports/{import}/cancel',
        ],
        'Reports: the report list needs a reports permission, each report its own (ReportController)' => [
            'GET api/v1/reports', 'GET api/v1/reports/{key}',
        ],
        'Any of several permissions, checked in the controller' => [
            'GET api/v1/cash-registers', 'GET api/v1/customers/{customerId}/statement', 'POST api/v1/customers/{customer}/due-reminder',
            'GET api/v1/inventory/stocktakes', 'GET api/v1/inventory/stocktakes/{stocktake}', 'GET api/v1/inventory/stocktakes/{stocktake}/lines',
            'GET api/v1/layaways', 'GET api/v1/layaways/settings', 'GET api/v1/layaways/{layaway}',
            'GET api/v1/loyalty/settings', 'GET api/v1/loyalty/balances', 'GET api/v1/loyalty/customers/{customerId}',
            'GET api/v1/pos/drawer-openings', 'GET api/v1/return-reasons', 'GET api/v1/shipping/areas', 'GET api/v1/shipping/couriers', 'GET api/v1/shipping/pickup-points',
            'GET api/v1/shipping/zones', 'POST api/v1/web-orders/quote', 'POST api/v1/web-orders/{webOrder}/cancel',
        ],
        'Purchasing approvals and requisitions: requester / approver permissions per action (PurchasingRules::requireAny)' => [
            'GET api/v1/purchasing/approvals', 'GET api/v1/purchasing/approval-settings', 'POST api/v1/purchasing/orders/{order}/approve',
            'POST api/v1/purchasing/orders/{order}/reject', 'GET api/v1/purchasing/requisitions', 'GET api/v1/purchasing/requisitions/estimates',
            'GET api/v1/purchasing/requisitions/{requisition}', 'PUT api/v1/purchasing/requisitions/{requisition}',
            'POST api/v1/purchasing/requisitions/{requisition}/submit', 'POST api/v1/purchasing/requisitions/{requisition}/approve',
            'POST api/v1/purchasing/requisitions/{requisition}/reject', 'POST api/v1/purchasing/requisitions/{requisition}/cancel',
        ],
        "HR self-service: the caller's own linked employee (clock, leave, balances), else hr.view / leave.approve / attendance.manage (Hr controllers and actions)" => [
            'GET api/v1/hr/me', 'POST api/v1/hr/attendance/clock', 'GET api/v1/hr/leave-types', 'GET api/v1/hr/leave-requests',
            'POST api/v1/hr/leave-requests', 'POST api/v1/hr/leave-requests/{leaveRequest}/cancel', 'GET api/v1/hr/employees/{employee}/leave-balances',
            // HR2: only the payslips of the caller's own linked employee (MyPayslipController).
            'GET api/v1/hr/me/payslips', 'GET api/v1/hr/me/payslips/{lineId}',
            // HR3a: the caller's own roster (RosterController::mine).
            'GET api/v1/hr/me/roster',
        ],
        'HR3a: shifts are read with hr.view or attendance.view (RosterController::shifts)' => [
            'GET api/v1/hr/shifts',
        ],
        'HR2: either of two permissions — HR settings (hr.view / payroll.view / hr.manage / payroll.manage to read; hr.manage for HR fields, payroll.manage for payroll fields) and the employee list (hr.view or payroll.manage)' => [
            'GET api/v1/hr/settings', 'PUT api/v1/hr/settings', 'GET api/v1/hr/employees',
        ],
        'POS1a / REG1: manager approval by PIN — pos.sell, or cash_registers.operate for register_close (Pos ApprovalController)' => [
            'GET api/v1/pos/approvers', 'POST api/v1/pos/approvals',
        ],
        "Sales and register sessions: branch access, or the cashier's own sessions (scopeVisible / assertVisible)" => [
            'GET api/v1/sales', 'GET api/v1/sales/{sale}', 'POST api/v1/sales/{sale}/receipt-prints', 'GET api/v1/register-sessions', 'GET api/v1/register-sessions/{registerSession}',
            'POST api/v1/register-sessions/{registerSession}/close',
        ],
    ];

    public function test_every_api_route_is_signed_in_and_authorized_or_listed_with_a_reason(): void
    {
        $public = self::flatten(self::PUBLIC);
        $controllerAuthorized = self::flatten(self::CONTROLLER_AUTHORIZED);
        $this->assertSame([], array_values(array_intersect_key($public, $controllerAuthorized)), 'A route is listed twice.');

        $failures = [];
        $seen = [];
        foreach ($this->apiRoutes() as $key => $middleware) {
            $seen[$key] = true;
            $staff = in_array(Authenticate::class.':sanctum', $middleware, true);
            $shopper = in_array(Authenticate::class.':customer', $middleware, true);
            $authorized = array_filter($middleware, fn (string $m) => str_starts_with($m, Authorize::class.':') || $m === EnsurePlatformAdmin::class) !== [];

            if (! $staff && ! $shopper) {
                if (! isset($public[$key])) {
                    $failures[] = "{$key}: no sign-in (add auth middleware, or list it in PUBLIC with a reason)";
                }

                continue;
            }
            if (isset($public[$key])) {
                $failures[] = "{$key}: listed in PUBLIC but needs a sign-in now (remove the entry)";
            }
            if ($staff && ! $authorized && ! isset($controllerAuthorized[$key])) {
                $failures[] = "{$key}: staff route without can:/platform (add it, or list it in CONTROLLER_AUTHORIZED with a reason)";
            }
            if (isset($controllerAuthorized[$key]) && (! $staff || $authorized)) {
                $failures[] = "{$key}: listed in CONTROLLER_AUTHORIZED but no longer needs it (remove the entry)";
            }
        }
        foreach (array_keys($public + $controllerAuthorized) as $key) {
            if (! isset($seen[$key])) {
                $failures[] = "{$key}: listed but there is no such route (remove the entry)";
            }
        }

        $this->assertGreaterThan(500, count($seen), 'The API routes were not found.');
        $this->assertSame([], $failures, implode("\n", $failures));
    }

    /**
     * Every `api/*` route as "METHOD uri" → its resolved middleware (as `route:list -v` shows it).
     *
     * @return array<string, list<string>>
     */
    private function apiRoutes(): array
    {
        /** @var Router $router */
        $router = $this->app->make(Router::class);
        $routes = [];
        foreach ($router->getRoutes()->getRoutes() as $route) {
            /** @var Route $route */
            if (! str_starts_with($route->uri(), 'api/')) {
                continue;
            }
            $method = array_values(array_diff($route->methods(), ['HEAD']))[0] ?? 'GET';
            $routes["{$method} {$route->uri()}"] = array_values(array_filter($router->gatherRouteMiddleware($route), 'is_string'));
        }

        return $routes;
    }

    /**
     * @param  array<string, list<string>>  $groups
     * @return array<string, string> route → reason
     */
    private static function flatten(array $groups): array
    {
        $flat = [];
        foreach ($groups as $reason => $keys) {
            foreach ($keys as $key) {
                $flat[$key] = $reason;
            }
        }

        return $flat;
    }
}
