<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\Inventory\Application\Actions\PostStockAdjustment;
use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderAddress;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Orders\Infrastructure\Notifications\OrderShippingStatusEmail;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Orders\Tests\Fakes\FakeSmsSender;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Sms\Application\Contracts\SmsSender;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * BD3 click & collect: pickup points (staff CRUD, one per active store), the storefront
 * checkout with a pickup point instead of an address (no delivery fee, no COD fee, no advance,
 * stock from the pickup point's store), the ready → collected workflow (no courier, the
 * `order_ready` text message, no courier e-mails) and tenant isolation.
 */
class ClickAndCollectTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private FakeSmsSender $sms;

    /** @var array{id: string, store_id: string} */
    private array $uttara;

    private string $uttaraStoreId;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->sms = new FakeSmsSender;
        $this->app->instance(SmsSender::class, $this->sms);
        $this->buildShop();
        $this->actingAsUser($this->tenant['admin']);

        // A second branch (with its MAIN store) for a pickup point with its own stock.
        $branch = $this->postJson('/api/v1/branches', ['code' => 'UTT', 'name' => 'Uttara', 'address' => 'Sector 7, Uttara', 'phone' => '01811111111'])
            ->assertCreated()->json('data');
        $this->uttaraStoreId = $branch['stores'][0]['id'];
        $this->inTenant($this->tenant['organization'], fn () => app(PostStockAdjustment::class)($this->tenant['admin']->fresh(), [
            'store_id' => $this->uttaraStoreId,
            'reason' => 'opening',
            'lines' => [['variant_id' => $this->v['SHIRT'], 'quantity' => '3', 'unit_cost' => '1.00']],
        ]));
        $this->uttara = $this->postJson('/api/v1/shipping/pickup-points', [
            'store_id' => $this->uttaraStoreId, 'name' => 'Uttara shop', 'instructions' => 'Bring your order number.',
        ])->assertCreated()->json('data');
        $this->asVisitor();
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function act(string $orderId, string $action, array $body = []): TestResponse
    {
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);

        return $this->postJson("/api/v1/web-orders/{$orderId}/{$action}", $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    public function test_pickup_points_are_managed_per_store_and_listed_to_shoppers(): void
    {
        $this->actingAsUser($this->tenant['admin']);
        $list = $this->getJson('/api/v1/shipping/pickup-points')->assertOk()->json('data');
        $this->assertSame(['Uttara shop'], array_column($list['pickup_points'], 'name'));
        $this->assertSame('Uttara', $list['pickup_points'][0]['branch_name']);
        $this->assertContains($this->uttaraStoreId, array_column($list['stores'], 'id'));

        // One pickup point per store; an unknown store is a field error.
        $this->postJson('/api/v1/shipping/pickup-points', ['store_id' => $this->uttaraStoreId, 'name' => 'Again'])
            ->assertStatus(422)->assertJsonPath('error.code', 'PICKUP_POINT_EXISTS');
        $this->postJson('/api/v1/shipping/pickup-points', ['store_id' => (string) Str::uuid(), 'name' => 'Nowhere'])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['store_id']]]);
        $main = $this->postJson('/api/v1/shipping/pickup-points', ['store_id' => $this->tenant['store']->id, 'name' => 'Main shop', 'is_active' => false])
            ->assertCreated()->json('data');
        $this->patchJson("/api/v1/shipping/pickup-points/{$main['id']}", ['name' => 'Dhanmondi shop', 'sort_order' => 1])->assertOk()->assertJsonPath('data.name', 'Dhanmondi shop');

        // Shoppers see active pickup points of open stores only, with the branch's address and phone.
        $this->asVisitor();
        $this->clearBrowser();
        $this->addToCart('SHIRT', 1);
        $options = $this->browse('GET', $this->storeUrl('checkout/options'))->assertOk()->json('data');
        $this->assertTrue($options['available']);
        $this->assertTrue($options['delivery_available']);
        $this->assertSame(['Uttara shop'], array_column($options['pickup_points'], 'name'));
        $this->assertSame(['name' => 'Uttara', 'address' => 'Sector 7, Uttara', 'phone' => '01811111111'], $options['pickup_points'][0]['branch']);
        $this->assertSame('Bring your order number.', $options['pickup_points'][0]['instructions']);

        // A pickup point no order used can be deleted; the other is deleted after the order below.
        $this->actingAsUser($this->tenant['admin']);
        $this->deleteJson("/api/v1/shipping/pickup-points/{$main['id']}")->assertNoContent();
        $this->assertSame(1, count($this->getJson('/api/v1/shipping/pickup-points')->json('data.pickup_points')));
    }

    public function test_pickup_order_is_placed_without_address_or_delivery_fee_and_collected(): void
    {
        $this->addToCart('SHIRT', 2);
        $body = ['contact' => ['phone' => '01712345678'], 'pickup_point_id' => $this->uttara['id'], 'payment_method' => 'cod'];
        $preview = $this->previewCheckout($body)->assertOk()->json('data');
        $this->assertSame('pickup', $preview['fulfilment']);
        $this->assertSame($this->uttara['id'], $preview['pickup_point_id']);
        $this->assertSame(['0.00', '0.00', '900.00', 'cod', null, []], [$preview['shipping_total'], $preview['cod_fee'], $preview['total'], $preview['payment_method'], $preview['shipping_method_id'], $preview['shipping_methods']]);
        $this->assertNull($preview['cod_advance']);
        $this->assertNull($preview['shipping_breakdown']);

        // Placed with the contact only: no address, no delivery method.
        $placed = $this->placeOrder([
            'contact' => ['name' => 'Rina Akter', 'email' => 'rina@example.test', 'phone' => '01712345678'],
            'pickup_point_id' => $this->uttara['id'],
            'payment_method' => 'cod',
            'expected_total' => '900.00',
        ])->assertCreated()->json('data.order');
        $this->assertSame('confirmed', $placed['status']);
        $this->assertSame('pickup', $placed['fulfilment']);
        $this->assertNull($placed['shipping_address']);
        $this->assertSame('Uttara shop', $placed['shipping_method_name']);
        $this->assertSame(['Uttara shop', 'Bring your order number.', 'Sector 7, Uttara'], [$placed['pickup_point']['name'], $placed['pickup_point']['instructions'], $placed['pickup_point']['branch']['address']]);
        $this->assertSame(['0.00', '900.00'], [$placed['shipping_total'], $placed['total']]);
        $this->assertNull($placed['shipping_breakdown']);

        /** @var Order $order */
        $order = Order::query()->withoutGlobalScopes()->where('number', $placed['number'])->firstOrFail();
        $this->assertSame([$this->uttaraStoreId, $this->uttara['id'], 'Uttara shop', null], [$order->store_id, $order->pickup_point_id, $order->pickup_point_name, $order->shipping_method_id]);
        $this->assertSame(0, OrderAddress::query()->withoutGlobalScopes()->where('order_id', $order->id)->count());
        // Stock left the pickup point's store, not the fulfilment store.
        $this->assertSame('1.000', (string) StockLevel::query()->withoutGlobalScopes()->where('store_id', $this->uttaraStoreId)->where('variant_id', $this->v['SHIRT'])->value('quantity'));
        $this->assertSame('5.000', (string) StockLevel::query()->withoutGlobalScopes()->where('store_id', $this->tenant['store']->id)->where('variant_id', $this->v['SHIRT'])->value('quantity'));

        // The used pickup point can no longer be deleted.
        $this->actingAsUser($this->tenant['admin']);
        $this->deleteJson("/api/v1/shipping/pickup-points/{$this->uttara['id']}")->assertStatus(422)->assertJsonPath('error.code', 'IN_USE');

        // Staff: ready (not ship) → collected; labels and history follow.
        $staff = $this->getJson("/api/v1/web-orders/{$order->id}")->assertOk()->json('data');
        $this->assertSame(['pickup', 'Uttara shop'], [$staff['fulfilment'], $staff['pickup_point']['name']]);
        $this->act($order->id, 'process')->assertOk()->assertJsonPath('data.allowed_actions', ['ready', 'cancel', 'back_to_pending', 'delete', 'edit']);
        $this->act($order->id, 'ship', ['courier_id' => (string) Str::uuid()])->assertStatus(422)->assertJsonPath('error.code', 'PICKUP_ORDER');
        // WO4: nor delivered without a courier.
        $this->act($order->id, 'deliver-direct')->assertStatus(422)->assertJsonPath('error.code', 'PICKUP_ORDER');
        $ready = $this->act($order->id, 'ready')->assertOk()->json('data');
        $this->assertSame(['shipped', 'Ready for pickup'], [$ready['status'], $ready['status_label']]);
        $this->assertNotNull($ready['ready_at']);
        $this->assertNull($ready['shipment']);
        $this->assertSame('Ready for pickup at Uttara shop', end($ready['history'])['note']);
        $this->assertContains('deliver', $ready['allowed_actions']);
        $this->assertNotContains('add_shipment_event', $ready['allowed_actions']);
        $this->assertSame(0, Shipment::query()->withoutGlobalScopes()->where('order_id', $order->id)->count());

        $this->assertSame(['order_placed', 'order_ready'], $this->sms->eventNames());
        $this->assertSame('Uttara shop', $this->sms->events[1]['vars']['branch']);
        Notification::assertSentOnDemandTimes(OrderShippingStatusEmail::class, 0);

        $this->act($order->id, 'shipment/events', ['status' => 'in_transit'])->assertStatus(422)->assertJsonPath('error.code', 'PICKUP_ORDER');
        $collected = $this->act($order->id, 'deliver')->assertOk()->json('data');
        $this->assertSame(['delivered', 'Collected'], [$collected['status'], $collected['status_label']]);
        $this->assertSame('Collected by the customer', end($collected['history'])['note']);
        $this->assertContains('record_cod_payment', $collected['allowed_actions']);
        $this->assertSame(['order_placed', 'order_ready'], $this->sms->eventNames());
        Notification::assertSentOnDemandTimes(OrderShippingStatusEmail::class, 0);

        // The list row and the shopper's track page carry the fulfilment too.
        $row = collect($this->getJson('/api/v1/web-orders')->assertOk()->json('data'))->firstWhere('number', $order->number);
        $this->assertSame(['pickup', 'Uttara shop', 'Collected'], [$row['fulfilment'], $row['pickup_point_name'], $row['status_label']]);
        $this->asVisitor();
        $this->clearBrowser();
        $this->browse('GET', $this->storeUrl('orders/track?number='.$order->number.'&phone=01712345678'))->assertOk()->assertJsonPath('data.status', 'delivered');
    }

    public function test_delivery_orders_cannot_be_marked_ready_and_pickup_needs_an_open_pickup_point(): void
    {
        // An inactive pickup point is refused; a delivery order is shipped, never "ready".
        $this->actingAsUser($this->tenant['admin']);
        $closed = $this->postJson('/api/v1/shipping/pickup-points', ['store_id' => $this->tenant['store']->id, 'name' => 'Closed', 'is_active' => false])->assertCreated()->json('data.id');
        $this->asVisitor();
        $this->addToCart('SHIRT', 1);
        $this->placeOrder(['contact' => ['name' => 'Rina', 'phone' => '01712345678'], 'pickup_point_id' => $closed, 'payment_method' => 'cod', 'expected_total' => '450.00'])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['pickup_point_id']]]);
        $this->previewCheckout(['pickup_point_id' => $closed, 'payment_method' => 'cod'])->assertOk()->assertJsonPath('data.fulfilment', 'delivery')->assertJsonPath('data.pickup_point_id', null);

        $number = $this->placeOrder($this->checkoutBody('510.00'))->assertCreated()->json('data.order.number');
        $id = (string) Order::query()->withoutGlobalScopes()->where('number', $number)->value('id');
        $this->act($id, 'process')->assertOk()->assertJsonPath('data.fulfilment', 'delivery');
        $this->act($id, 'ready')->assertStatus(422)->assertJsonPath('error.code', 'NOT_PICKUP_ORDER');
    }

    public function test_pickup_points_are_isolated_between_organizations(): void
    {
        $other = $this->provisionTenant('Other Shop');
        $this->actingAsUser($other['admin']);
        $this->assertSame([], $this->getJson('/api/v1/shipping/pickup-points')->assertOk()->json('data.pickup_points'));
        $this->patchJson("/api/v1/shipping/pickup-points/{$this->uttara['id']}", ['name' => 'Mine'])->assertNotFound();
        $this->deleteJson("/api/v1/shipping/pickup-points/{$this->uttara['id']}")->assertNotFound();
        // Another organization's store cannot carry a pickup point.
        $this->postJson('/api/v1/shipping/pickup-points', ['store_id' => $this->uttaraStoreId, 'name' => 'Theirs'])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['store_id']]]);
    }

    public function test_pickup_points_are_read_with_shipping_or_web_order_access(): void
    {
        $org = $this->tenant['organization'];
        $url = '/api/v1/shipping/pickup-points';

        // web_orders.view reads; only shipping.manage changes.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant));
        $this->getJson($url)->assertOk()->assertJsonCount(1, 'data.pickup_points');
        $this->patchJson("{$url}/{$this->uttara['id']}", ['name' => 'X'])->assertForbidden();

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier));
        $this->getJson($url)->assertForbidden();
    }
}
