<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\Customers\Application\Contracts\CustomerWebOrders;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Customers\Infrastructure\Models\CustomerGroup;
use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use App\Modules\Orders\Infrastructure\Notifications\OrderConfirmation;
use App\Modules\Orders\Infrastructure\Notifications\OrderReturnStatusEmail;
use App\Modules\Orders\Infrastructure\Notifications\OrderShippingStatusEmail;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Orders\Tests\Concerns\BuildsCustomerOrders;
use App\Modules\Payments\Tests\Concerns\InteractsWithRegisters;
use App\Modules\Sales\Application\Services\CustomerCredit;
use App\Modules\Sales\Application\Services\CustomerOverdue;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * CT3: members buy on credit in the online store. Shop from BuildsCheckout: Rice 60.50
 * (untracked), Pills 100 (7 in stock), Juice 120 + VAT 15 %, delivery inside Dhaka 60.
 */
class OnAccountOrdersTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsCustomerOrders, BuildsOnlineCatalog, InteractsWithRegisters, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    private string $customerId;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->travelTo('2027-03-01 06:00:00');
        $this->buildShop();
        $this->postFrom($this->tenant['organization']);
        $this->staff();
        $this->putJson('/api/v1/payment-gateways/on_account', ['is_enabled' => true])->assertOk()->assertJsonPath('data.is_enabled', true);
        $this->clearBrowser();
        $this->registerShopper(self::HOST);
        $this->customerId = (string) Customer::query()->withoutGlobalScopes()->where('organization_id', $this->tenant['organization']->id)->where('email', 'shopper@example.test')->value('id');
        $this->terms('500');
    }

    private function terms(?string $limit, ?int $days = 15): void
    {
        $group = $this->inTenant($this->tenant['organization'], fn () => CustomerGroup::query()->firstOrCreate(['name' => 'Members'], ['credit_days' => $days]));
        DB::table('customer_groups')->where('id', $group->id)->update(['credit_days' => $days]);
        DB::table('customers')->where('id', $this->customerId)->update(['credit_limit' => $limit, 'customer_group_id' => $group->id]);
    }

    private function staff(): void
    {
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
    }

    /** Back in the member's own browser. */
    private function shopper(): void
    {
        $this->signIn('shopper@example.test');
    }

    /** @param array<string, int> $items */
    private function fill(array $items): void
    {
        $this->shopper();
        $this->browse('DELETE', $this->storeUrl('cart'))->assertOk();
        foreach ($items as $sku => $quantity) {
            $this->addToCart($sku, $quantity);
        }
    }

    /** @param array<string, int> $items */
    private function buy(array $items, string $total): TestResponse
    {
        $this->fill($items);

        return $this->placeOrder($this->checkoutBody($total, ['payment_method' => 'on_account']));
    }

    /** @param array<string, int> $items */
    private function delivered(array $items, string $total): Order
    {
        $number = $this->buy($items, $total)->assertCreated()->json('data.order.number');
        $this->advance($number, 'delivered');

        return $this->orderModel($number);
    }

    private function pay(string $amount): TestResponse
    {
        $this->staff();

        return $this->postJson('/api/v1/customer-payments', [
            'customer_id' => $this->customerId, 'branch_id' => $this->tenant['store']->branch_id, 'amount' => $amount, 'method' => 'bank_transfer', 'reference' => 'T1',
        ], ['Idempotency-Key' => (string) Str::uuid()]);
    }

    /** @return array<string, mixed> */
    private function position(): array
    {
        return $this->inTenant($this->tenant['organization'], fn () => app(CustomerCredit::class)->position(
            ['id' => $this->customerId, 'opening_balance' => '0', 'credit_limit' => (string) (DB::table('customers')->where('id', $this->customerId)->value('credit_limit') ?? '0')],
        ));
    }

    /** What the customer owes, the same in the balance, the list, the statement, the report and the books. */
    private function assertOwes(string $amount): void
    {
        $this->staff();
        $this->assertSame($amount, $this->position()['outstanding'], 'balance');
        $figures = $this->getJson("/api/v1/customers?ids[]={$this->customerId}")->assertOk()->json('data.0.figures');
        $this->assertSame($amount, $figures['due'], 'customer list');
        $overdue = $this->inTenant($this->tenant['organization'], fn () => app(CustomerOverdue::class)->of([$this->customerId])[$this->customerId]);
        $this->assertSame($overdue, ['overdue' => $figures['overdue'], 'pay_by' => $figures['pay_by']]);
        $this->assertSame($amount, $this->getJson("/api/v1/customers/{$this->customerId}/statement")->assertOk()->json('data.closing_balance'), 'statement');
        $row = collect($this->getJson('/api/v1/reports/customer_dues')->assertOk()->json('data'))->firstWhere('customer_id', $this->customerId);
        $this->assertSame($amount, $row['outstanding'] ?? '0.00', 'customer dues report');
        $books = DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->where('a.system_key', 'receivables')->where('l.party_id', $this->customerId)->selectRaw('coalesce(sum(l.debit - l.credit), 0)::numeric(18, 2) as balance')->value('balance');
        $this->assertSame($amount, (string) $books, 'books');
    }

    /** @param array<string, string> $quantities sku => quantity */
    private function returned(Order $order, array $quantities): OrderReturn
    {
        $this->staff();
        $lines = $order->lines()->withoutGlobalScopes()->get()->pluck('id', 'sku');
        $id = $this->step('/api/v1/web-orders/'.$order->id.'/returns', ['reason_code' => 'damaged', 'lines' => array_map(
            fn (string $sku) => ['order_line_id' => $lines[$sku], 'quantity' => $quantities[$sku]], array_keys($quantities),
        )])->assertCreated()->json('data.id');
        $this->step("/api/v1/web-order-returns/{$id}/approve")->assertOk();
        $this->step("/api/v1/web-order-returns/{$id}/receive", ['lines' => []])->assertOk();

        return OrderReturn::query()->withoutGlobalScopes()->findOrFail($id);
    }

    /** @param array<string, mixed> $body */
    private function step(string $url, array $body = []): TestResponse
    {
        return $this->postJson($url, $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    public function test_only_a_signed_in_member_with_a_credit_limit_is_offered_it(): void
    {
        $offered = fn () => in_array('on_account', array_column($this->browse('GET', $this->storeUrl('checkout/options'))->assertOk()->json('data.payment_methods'), 'code'), true);
        $this->fill(['PILLS' => 1]);
        $this->assertTrue($offered());
        $preview = $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'payment_method' => 'on_account'])->assertOk();
        $preview->assertJsonPath('data.payment_method', 'on_account')->assertJsonPath('data.total', '160.00')->assertJsonPath('data.cod_fee', '0.00');
        $this->assertSame([
            'outstanding' => '0.00', 'held' => '0.00', 'credit_limit' => '500.00', 'available' => '500.00', 'overdue' => '0.00', 'pay_by' => null, 'credit_days' => 15, 'problem' => null,
        ], $preview->json('data.credit'));

        // No limit, an inactive customer, or the store switched it off.
        $refused = function () use ($offered) {
            $this->assertFalse($offered());
            $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'payment_method' => 'on_account'])->assertOk()
                ->assertJsonPath('data.payment_method', null)->assertJsonPath('data.credit', null);
            $this->placeOrder($this->checkoutBody('160.00', ['payment_method' => 'on_account']))->assertUnprocessable();
        };
        $this->terms(null);
        $refused();
        $this->placeOrder($this->checkoutBody('160.00', ['payment_method' => 'on_account']))->assertJsonPath('error.code', 'CREDIT_NOT_AVAILABLE');
        $this->terms('500');
        $this->staff();
        $this->putJson('/api/v1/payment-gateways/on_account', ['is_enabled' => false])->assertOk();
        $this->shopper();
        $refused();
        $this->staff();
        $this->putJson('/api/v1/payment-gateways/on_account', ['is_enabled' => true])->assertOk();

        // A guest: neither offered nor accepted, whatever e-mail or phone they type.
        $this->clearBrowser();
        $this->addToCart('PILLS', 1);
        $refused();

        // Orders staff enter and landing pages never offer it.
        $this->staff();
        $this->postJson('/api/v1/web-orders/quote', ['lines' => [['variant_id' => $this->v['PILLS'], 'quantity' => '1']], 'customer_id' => $this->customerId, 'payment_method' => 'on_account'])
            ->assertUnprocessable()->assertJsonValidationErrors('payment_method', 'error.details');
        $this->assertSame(0, Order::query()->withoutGlobalScopes()->count());
        $this->assertSame('7.000', number_format((float) StockLevel::query()->withoutGlobalScopes()->where('variant_id', $this->v['PILLS'])->sum('quantity'), 3, '.', ''));
    }

    public function test_orders_hold_the_limit_until_cancelled_or_delivered_and_the_till_shares_it(): void
    {
        $this->terms('400');
        $first = $this->buy(['PILLS' => 2], '260.00')->assertCreated()
            ->assertJsonPath('data.order.status', 'confirmed')->assertJsonPath('data.order.payment_status', 'unpaid')
            ->assertJsonPath('data.order.on_account', ['amount' => '260.00', 'credit_days' => 15, 'due_date' => null])->json('data.order.number');
        Notification::assertSentTo(new AnonymousNotifiable, OrderConfirmation::class, fn (OrderConfirmation $n) => str_contains(
            (string) $n->toMail(new AnonymousNotifiable)->render(), 'is added to your account when the order is delivered. Please pay it within 15 days of delivery.'));
        $this->assertOwes('0.00');
        $this->assertSame(['260.00', '140.00'], [$this->position()['held'], $this->position()['available']]);

        // 140 left: 160 does not fit, online or at the till.
        $this->fill(['PILLS' => 1]);
        $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'payment_method' => 'on_account'])->assertOk()
            ->assertJsonPath('data.payment_method', null)->assertJsonPath('data.credit.problem', 'limit')->assertJsonPath('data.credit.available', '140.00');
        $this->placeOrder($this->checkoutBody('160.00', ['payment_method' => 'on_account']))->assertUnprocessable()
            ->assertJsonPath('error.code', 'CREDIT_LIMIT_EXCEEDED')->assertJsonPath('error.details.available', '140.00');
        $this->staff();
        $this->openSession($this->tenant['admin'], $this->tenant['store']->branch_id);
        $sale = ['store_id' => $this->tenant['store']->id, 'customer_id' => $this->customerId, 'lines' => [['variant_id' => $this->v['PILLS'], 'quantity' => '2']], 'payments' => []];
        $this->step('/api/v1/pos/checkout', $sale)->assertUnprocessable()->assertJsonPath('error.code', 'CREDIT_LIMIT_EXCEEDED')
            ->assertJsonPath('error.details.held', '260.00')->assertJsonPath('error.details.available', '140.00');

        // Cancelling (here by the member) frees it; nothing is owed.
        $this->shopper();
        $this->browse('POST', $this->storeUrl("account/orders/{$first}/cancel"), [], ['Idempotency-Key' => (string) Str::uuid()])->assertOk();
        $this->assertSame(['0.00', '400.00'], [$this->position()['held'], $this->position()['available']]);
        $this->buy(['PILLS' => 3], '360.00')->assertCreated();
        $this->assertOwes('0.00');
    }

    public function test_a_delivered_order_is_owed_with_a_pay_by_day_and_paid_like_any_due(): void
    {
        // Delivered at 20:00 UTC: already the next day in Dhaka.
        $number = $this->buy(['PILLS' => 2], '260.00')->assertCreated()->json('data.order.number');
        $this->terms('500', 3); // later terms do not touch an order already placed
        $this->travelTo('2027-03-02 20:00:00');
        $this->advance($number, 'delivered');
        $order = $this->orderModel($number);
        $this->assertSame(['2027-03-18', 'unpaid', '0.00'], [$order->due_date->toDateString(), $order->payment_status->value, (string) $order->paid_total]);
        Notification::assertSentTo(new AnonymousNotifiable, OrderShippingStatusEmail::class, fn (OrderShippingStatusEmail $n) => $n->payLine === '260.00 BDT is now on your account. Please pay it by 18 Mar 2027.');
        $this->assertOwes('260.00');
        $this->assertSame(['held' => '0.00', 'available' => '240.00', 'overdue' => '0.00', 'pay_by' => '2027-03-18'], array_intersect_key($this->position(), ['held' => 1, 'available' => 1, 'overdue' => 1, 'pay_by' => 1]));
        $this->assertSame('0.00', DB::table('shipments')->where('order_id', $order->id)->value('cod_amount'));
        $this->assertSame(0, DB::table('payments')->where('source_type', 'online_order')->count());

        // The member sees it in their account; the statement names the order.
        $this->shopper();
        $this->browse('GET', $this->storeUrl('account/credit'))->assertOk()->assertJsonPath('data.credit.outstanding', '260.00')
            ->assertJsonPath('data.credit.available', '240.00')->assertJsonPath('data.credit.pay_by', '2027-03-18')->assertJsonPath('data.credit.credit_days', 3);
        $this->browse('GET', $this->storeUrl("account/orders/{$number}"))->assertOk()->assertJsonPath('data.on_account.due_date', '2027-03-18')->assertJsonPath('data.returnable', true);
        $this->staff();
        $this->assertSame([['2027-03-03', 'web_order', $number, '260.00']], array_map(
            fn (array $e) => [$e['date'], $e['type'], $e['number'], $e['amount']], $this->getJson("/api/v1/customers/{$this->customerId}/statement")->json('data.entries')));
        $this->assertSame('260.00', $this->getJson("/api/v1/customers?ids[]={$this->customerId}")->json('data.0.figures.total_spent'));

        $activity = $this->inTenant($this->tenant['organization'], fn () => app(CustomerWebOrders::class)->summary($this->customerId)['orders']);
        $this->assertSame(['260.00', '260.00'], [$activity['total_spent'], $activity['average_order']]);

        // Overdue the day after: nothing more on credit, online or for a smaller order.
        $this->travelTo('2027-03-18 19:00:00');
        $this->assertSame('260.00', $this->position()['overdue']);
        $this->fill(['RICE' => 1]);
        $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'payment_method' => 'on_account'])->assertOk()
            ->assertJsonPath('data.payment_method', null)->assertJsonPath('data.credit.problem', 'overdue');
        $this->placeOrder($this->checkoutBody('120.50', ['payment_method' => 'on_account']))->assertUnprocessable()
            ->assertJsonPath('error.code', 'CREDIT_OVERDUE')->assertJsonPath('error.details.pay_by', '2027-03-18');

        // A part, then the rest, at the till or in Payments: the order itself needs no payment.
        $this->pay('100')->assertCreated();
        $this->assertOwes('160.00');
        $this->pay('200')->assertUnprocessable()->assertJsonPath('error.code', 'PAYMENT_EXCEEDS_BALANCE');
        $this->pay('160')->assertCreated();
        $this->assertOwes('0.00');
        $this->assertNull($this->position()['pay_by']);
        $this->buy(['RICE' => 1], '120.50')->assertCreated();
    }

    public function test_a_return_comes_off_the_due_first_and_only_the_rest_is_paid_out(): void
    {
        $order = $this->delivered(['PILLS' => 3], '360.00');

        // Nothing paid yet: all of it comes off the due, no money moves and no method is asked.
        $return = $this->returned($order, ['PILLS' => '1']);
        $this->getJson("/api/v1/web-order-returns/{$return->id}")->assertOk()->assertJsonPath('data.on_account', ['credited' => '100.00', 'payout' => '0.00']);
        $this->step("/api/v1/web-order-returns/{$return->id}/refund")->assertOk()
            ->assertJsonPath('data.status', 'refunded')->assertJsonPath('data.refund_method', null)->assertJsonPath('data.payments', [])
            ->assertJsonPath('data.on_account', ['credited' => '100.00', 'payout' => '0.00'])->assertJsonPath('data.order.payment_status', 'partially_refunded');
        Notification::assertSentTo(new AnonymousNotifiable, OrderReturnStatusEmail::class, fn (OrderReturnStatusEmail $n) => $n->step === 'refunded'
            && str_contains((string) $n->toMail(new AnonymousNotifiable)->render(), 'We took 100.00 BDT off what you owe'));
        $this->assertOwes('260.00');

        // 200 paid, 60 still owed: a return of 100 takes 60 off and pays 40 back.
        $this->pay('200')->assertCreated();
        $return = $this->returned($order, ['PILLS' => '1']);
        $this->step("/api/v1/web-order-returns/{$return->id}/refund")->assertUnprocessable()->assertJsonValidationErrors('method', 'error.details');
        $this->step("/api/v1/web-order-returns/{$return->id}/refund", ['method' => 'bank_transfer', 'reference' => 'R1'])->assertOk()
            ->assertJsonPath('data.on_account', ['credited' => '60.00', 'payout' => '40.00'])->assertJsonPath('data.payments.0.amount', '40.00');
        $this->assertOwes('0.00');

        // Everything paid: the last return, with the delivery fee, is paid out in full.
        $return = $this->returned($order, ['PILLS' => '1']);
        $this->step("/api/v1/web-order-returns/{$return->id}/refund", ['method' => 'bank_transfer'])->assertOk()
            ->assertJsonPath('data.on_account', ['credited' => '0.00', 'payout' => '100.00']);
        $this->assertOwes('0.00');
        $fresh = $this->orderModel($order->number);
        $this->assertSame(['160.00', '140.00', 'partially_refunded'], [(string) $fresh->credited_total, (string) $fresh->refunded_total, $fresh->payment_status->value]);
        $this->assertSame('60.00', $this->getJson("/api/v1/customers?ids[]={$this->customerId}")->json('data.0.figures.total_spent'));
        // What the order still adds: the total less both parts of the refunds, on the page and on paper.
        $this->getJson("/api/v1/web-orders/{$order->id}")->assertOk()->assertJsonPath('data.on_account.amount', '60.00');
        $this->getJson("/api/v1/web-orders/print?kind=invoice&ids[]={$order->id}")->assertOk()->assertJsonPath('data.orders.0.balance_due', '60.00');
    }

    public function test_a_changed_total_comes_back_with_the_credit_and_a_cancelled_order_owes_nothing(): void
    {
        $this->terms('300');
        $refused = $this->buy(['PILLS' => 2], '250.00')->assertStatus(409)->assertJsonPath('error.code', 'TOTAL_CHANGED')
            ->assertJsonPath('error.details.preview.payment_method', 'on_account');
        $this->assertSame(['300.00', null], [$refused->json('error.details.preview.credit.available'), $refused->json('error.details.preview.credit.problem')]);
        // The new total no longer fits: the preview says so and drops the method.
        $this->buy(['PILLS' => 3], '250.00')->assertStatus(409)->assertJsonPath('error.details.preview.credit.problem', 'limit')
            ->assertJsonPath('error.details.preview.payment_method', null);

        $number = $this->buy(['PILLS' => 2], '260.00')->assertCreated()->assertJsonPath('data.order.on_account.amount', '260.00')->json('data.order.number');
        $order = $this->orderModel($number);
        $this->staff();
        $this->step("/api/v1/web-orders/{$order->id}/cancel", ['reason' => 'Changed their mind'])->assertOk()->assertJsonPath('data.on_account', null);
        $this->assertSame('0.00', $this->position()['held']);
        $this->getJson("/api/v1/web-orders/print?kind=invoice&ids[]={$order->id}")->assertOk()->assertJsonPath('data.orders.0.balance_due', '0.00');
    }

    public function test_a_dearer_edit_must_fit_the_limit_and_a_delivered_order_is_not_deleted(): void
    {
        $this->terms('300');
        $number = $this->buy(['PILLS' => 2], '260.00')->assertCreated()->json('data.order.number');
        $id = $this->orderModel($number)->id;
        $edit = function (int $pills, string $total) use ($id) {
            $this->staff();

            return $this->putJson("/api/v1/web-orders/{$id}", [
                'contact' => ['name' => 'Rina Akter', 'phone' => '01712345678'], 'lines' => [['variant_id' => $this->v['PILLS'], 'quantity' => (string) $pills]],
                'address' => $this->inlineAddress(), 'shipping_method_id' => $this->methods['inside'], 'expected_total' => $total,
            ], ['Idempotency-Key' => (string) Str::uuid()]);
        };
        // The edit form prices the order with its own payment method; a new staff order cannot use it.
        $this->staff();
        $quote = ['lines' => [['variant_id' => $this->v['PILLS'], 'quantity' => '1']], 'payment_method' => 'on_account'];
        $this->postJson('/api/v1/web-orders/quote', $quote + ['order_id' => $id])->assertOk()->assertJsonPath('data.payment_method', 'on_account');
        $this->postJson('/api/v1/web-orders/quote', $quote)->assertUnprocessable()->assertJsonValidationErrors('payment_method', 'error.details');
        $edit(3, '360.00')->assertUnprocessable()->assertJsonPath('error.code', 'CREDIT_LIMIT_EXCEEDED');
        $edit(1, '160.00')->assertOk()->assertJsonPath('data.total', '160.00');
        $this->assertSame('160.00', $this->position()['held']);
        $edit(2, '260.00')->assertOk();

        $this->advance($number, 'delivered');
        $this->staff();
        $this->getJson("/api/v1/web-orders/{$id}/permanent")->assertOk()->assertJsonPath('data.deletable', false)->assertJsonPath('data.reason', 'on_account');
        $this->deleteJson("/api/v1/web-orders/{$id}/permanent", ['confirm_number' => $number])->assertConflict()->assertJsonPath('error.details.reason', 'on_account');
        $this->assertOwes('260.00');
    }

    public function test_a_member_of_another_shop_sees_and_uses_only_their_own_credit(): void
    {
        $this->delivered(['PILLS' => 2], '260.00');
        $rival = $this->openStore('Rival Kids', 'rival.example.test');
        $this->clearBrowser();
        $this->registerShopper('rival.example.test');
        $this->browse('GET', $this->storeUrl('account/credit', 'rival.example.test'))->assertOk()->assertJsonPath('data.credit', null);
        $this->clearBrowser();
        $this->browse('GET', $this->storeUrl('account/credit'))->assertUnauthorized();
        $this->inTenant($rival['organization'], fn () => $this->assertSame('0.00', app(CustomerCredit::class)->dues([$this->customerId])[$this->customerId]));
    }
}
