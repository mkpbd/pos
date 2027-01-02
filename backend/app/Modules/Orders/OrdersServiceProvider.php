<?php

namespace App\Modules\Orders;

use App\Modules\Cart\Domain\CartOwner;
use App\Modules\Cart\Presentation\Http\Support\CartCookie;
use App\Modules\Customers\Application\Contracts\CustomerListFigures;
use App\Modules\Customers\Application\Contracts\CustomerTimelineSource;
use App\Modules\Customers\Application\Contracts\CustomerWebOrders;
use App\Modules\Customers\Application\Services\MoveCustomerRows;
use App\Modules\Marketing\Application\Contracts\AttributedOrders;
use App\Modules\Marketing\Application\Contracts\ConversionOrders;
use App\Modules\Orders\Application\Contracts\ChatOrders;
use App\Modules\Orders\Application\Contracts\CustomerOrderStatus;
use App\Modules\Orders\Application\Contracts\OrderBaskets;
use App\Modules\Orders\Application\Contracts\OrderedUnits;
use App\Modules\Orders\Application\Contracts\OrderLineReviews;
use App\Modules\Orders\Application\Contracts\OrderLoyalty;
use App\Modules\Orders\Application\Contracts\OrderPreviews;
use App\Modules\Orders\Application\Contracts\PurchaseVerifier;
use App\Modules\Orders\Application\Events\OrderCancelledByCustomer;
use App\Modules\Orders\Application\Events\OrderCancelledWithRefund;
use App\Modules\Orders\Application\Events\OrderPlaced;
use App\Modules\Orders\Application\Events\OrderReturnRequested;
use App\Modules\Orders\Application\Events\OrderReturnUpdated;
use App\Modules\Orders\Application\Events\OrderStatusChanged;
use App\Modules\Orders\Application\Services\NoOrderLineReviews;
use App\Modules\Orders\Application\Services\NoOrderLoyalty;
use App\Modules\Orders\Infrastructure\Console\ExpirePendingOrdersCommand;
use App\Modules\Orders\Infrastructure\Console\SyncCourierStatusesCommand;
use App\Modules\Orders\Infrastructure\EloquentAttributedOrders;
use App\Modules\Orders\Infrastructure\EloquentChatOrders;
use App\Modules\Orders\Infrastructure\EloquentConversionOrders;
use App\Modules\Orders\Infrastructure\EloquentCustomerOrderStatus;
use App\Modules\Orders\Infrastructure\EloquentCustomerWebOrders;
use App\Modules\Orders\Infrastructure\EloquentOrderBaskets;
use App\Modules\Orders\Infrastructure\EloquentOrderedUnits;
use App\Modules\Orders\Infrastructure\EloquentOrderPreviews;
use App\Modules\Orders\Infrastructure\EloquentPurchaseVerifier;
use App\Modules\Orders\Infrastructure\Models\CodRemittance;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use App\Modules\Orders\Infrastructure\Notifications\SendOrderCancelledNotifications;
use App\Modules\Orders\Infrastructure\Notifications\SendOrderCancelledWithRefundNotifications;
use App\Modules\Orders\Infrastructure\Notifications\SendOrderPlacedNotifications;
use App\Modules\Orders\Infrastructure\Notifications\SendOrderReturnNotifications;
use App\Modules\Orders\Infrastructure\Notifications\SendOrderSms;
use App\Modules\Orders\Infrastructure\Notifications\SendOrderStatusEmails;
use App\Modules\Orders\Infrastructure\OnAccountOrders;
use App\Modules\Orders\Infrastructure\OrderCustomerListFigures;
use App\Modules\Orders\Infrastructure\OrderCustomerTimeline;
use App\Modules\Orders\Presentation\Http\Support\OrderAccess;
use App\Modules\Sales\Application\Contracts\CustomerDebtSource;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;

/**
 * Web orders (ADR-003): storefront checkout (preview, placement with stock leaving the
 * fulfilment store, COD and bank transfer), the guest/customer order page, the staff web
 * orders list and workflow (confirm payment, process, ship, deliver, record COD payment,
 * cancel with restock), the confirmation e-mail and staff notification, and the scheduled
 * expiry of unpaid bank-transfer orders (`orders:expire-pending`); the customer's own orders
 * (E9: history, detail, cancel, re-order) and the `PurchaseVerifier` the Reviews module asks;
 * fulfilment (E10a): shipments with courier events, the orders board (filters, counts, bulk
 * processing), print data and couriers' COD remittances; online returns and refunds (E10b):
 * customer requests, staff approval, receipt with restock to the original batches, refunds
 * through the payments ledger, and the `CustomerWebOrders` summary for the customer card.
 * BD1a: phone-only checkout and the SMS code check of the mobile number, order text messages
 * (OrderStatusChanged + SendOrderSms) and "track my order" with the order and mobile numbers.
 */
class OrdersServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        $this->app->bind(PurchaseVerifier::class, EloquentPurchaseVerifier::class);
        // E10b: web orders and returns on the admin customer card.
        $this->app->bind(CustomerWebOrders::class, EloquentCustomerWebOrders::class);
        // CU1: shop / online / account / loyalty figures of the customer list.
        $this->app->tag([OrderCustomerListFigures::class], CustomerListFigures::TAG);
        $this->app->tag([OrderCustomerTimeline::class], CustomerTimelineSource::TAG);
        // CT3: orders on account count as customer dues (declared by Sales).
        $this->app->tag([OnAccountOrders::class], CustomerDebtSource::TAG);
        // CU1c: merging duplicate customers.
        MoveCustomerRows::register($this->app, 'orders');
        // Replaced by the Reviews module when it is installed.
        $this->app->bindIf(OrderLineReviews::class, NoOrderLineReviews::class);
        // LOY2: replaced by the Loyalty module (points on delivered web orders).
        $this->app->bindIf(OrderLoyalty::class, NoOrderLoyalty::class);
        // P1b: web orders as baskets for "frequently bought together" (OnlineCatalog).
        $this->app->bind(OrderBaskets::class, EloquentOrderBaskets::class);
        // SGP1: units ordered online for the catalog's popularity figures (OnlineCatalog).
        $this->app->bind(OrderedUnits::class, EloquentOrderedUnits::class);
        // P2a: web orders by campaign attribution (declared by Marketing).
        $this->app->bind(AttributedOrders::class, EloquentAttributedOrders::class);
        // B14: masked orders for the store builder's order page sample (Storefront).
        $this->app->bind(OrderPreviews::class, EloquentOrderPreviews::class);
        // AI2b: the signed-in shopper's own orders for the shop assistant (AI).
        $this->app->bind(CustomerOrderStatus::class, EloquentCustomerOrderStatus::class);
        // LC1b: orders staff send into a live chat.
        $this->app->bind(ChatOrders::class, EloquentChatOrders::class);
        // BD1c: placed orders for the Meta Conversions API (declared by Marketing).
        $this->app->bind(ConversionOrders::class, EloquentConversionOrders::class);
    }

    public function boot(): void
    {
        parent::boot();

        Event::listen(OrderPlaced::class, SendOrderPlacedNotifications::class);
        Event::listen(OrderCancelledByCustomer::class, SendOrderCancelledNotifications::class);
        Event::listen(OrderCancelledWithRefund::class, SendOrderCancelledWithRefundNotifications::class);
        Event::listen(OrderReturnRequested::class, [SendOrderReturnNotifications::class, 'requested']);
        Event::listen(OrderReturnUpdated::class, [SendOrderReturnNotifications::class, 'updated']);
        // BD1a: the shopper's order text messages.
        Event::listen(OrderPlaced::class, [SendOrderSms::class, 'placed']);
        Event::listen(OrderStatusChanged::class, [SendOrderSms::class, 'statusChanged']);
        // BD2b: "on its way" / "delivered" e-mails to the shopper.
        Event::listen(OrderStatusChanged::class, SendOrderStatusEmails::class);

        // WS-01: staff routes bind only orders of the user's branches (returns by their order,
        // remittances when all their orders are); another branch's answers 404 like an unknown id.
        Route::bind('webOrder', fn (string $id) => Order::query()->inBranches(OrderAccess::branches(request()))->findOrFail($id));
        Route::bind('orderReturn', fn (string $id) => OrderAccess::returns(OrderReturn::query(), OrderAccess::branches(request()))->findOrFail($id));
        Route::bind('codRemittance', fn (string $id) => OrderAccess::remittances(CodRemittance::query(), OrderAccess::branches(request()))->findOrFail($id));

        // Checkout preview and placement: per IP and cart (ADR-015).
        RateLimiter::for('checkout', function (Request $request) {
            $customerId = Auth::guard('customer')->id();
            $token = CartCookie::token($request);
            $who = $customerId !== null ? 'customer:'.$customerId : ($token !== null ? 'cart:'.CartOwner::hashToken($token) : 'none');

            return Limit::perMinute((int) config('pos.checkout_rate_limit'))->by('checkout:'.$request->ip().'|'.$who);
        });

        // BD1a: "track my order" (order number + mobile number) per IP.
        RateLimiter::for('order-track', fn (Request $request) => Limit::perMinute(10)->by('order-track:'.$request->ip()));

        if ($this->app->runningInConsole()) {
            $this->commands([ExpirePendingOrdersCommand::class, SyncCourierStatusesCommand::class]);
        }
    }

    protected function permissions(): array
    {
        return [
            'web_orders.view' => 'View online store orders',
            'web_orders.manage' => 'Process online store orders: confirm payments, ship, deliver, record cash on delivery, cancel',
            'web_orders.remit' => 'Record and view couriers\' cash-on-delivery remittances',
            'web_orders.refund' => 'Handle online returns of web orders (create, approve, reject, receive, refund) and cancel paid orders with a refund',
            // BD1b.
            'web_orders.create' => 'Enter orders taken by phone or chat',
            'web_orders.edit' => 'Change unpaid orders before they ship',
        ];
    }
}
