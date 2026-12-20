<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderStatusChange;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Orders\Infrastructure\Models\ShipmentEvent;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shipping\Infrastructure\Models\Courier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SHIP1: couriers linked to the Steadfast API, pickup requests (one order and the board's
 * selection), the courier's status webhook and the scheduled status check.
 */
class CourierBookingTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const API = 'https://portal.packzy.com/api/v1/';

    private string $steadfast;

    private string $manual;

    private int $consignment = 9000;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        config(['services.steadfast.base_url' => 'https://portal.packzy.com/api/v1']);
        $this->buildShop();
        $this->staff();
        $this->steadfast = $this->postJson('/api/v1/shipping/couriers', [
            'name' => 'Steadfast', 'provider' => 'steadfast', 'api_key' => 'key-123', 'secret_key' => 'secret-456',
            'tracking_url_template' => 'https://steadfast.com.bd/t/{tracking}',
        ])->assertCreated()->json('data.id');
        $this->manual = $this->postJson('/api/v1/shipping/couriers', ['name' => 'Bike boy'])->assertCreated()->json('data.id');
    }

    private function fakeSteadfast(?callable $create = null): void
    {
        Http::fake([
            self::API.'create_order' => $create ?? function (HttpRequest $request) {
                $id = ++$this->consignment;

                return Http::response(['status' => 200, 'message' => 'Consignment has been created successfully.', 'consignment' => [
                    'consignment_id' => $id, 'invoice' => $request['invoice'], 'tracking_code' => 'SF'.$id, 'status' => 'in_review',
                ]]);
            },
            self::API.'get_balance' => Http::response(['status' => 200, 'current_balance' => 1250]),
            self::API.'status_by_cid/*' => Http::response(['status' => 200, 'delivery_status' => 'pending']),
        ]);
    }

    private function order(string $payment = 'cod'): string
    {
        $this->clearBrowser();
        $this->addToCart('RICE', 2);
        $method = $this->methods['inside'];
        $total = $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'shipping_method_id' => $method, 'payment_method' => $payment])->json('data.total');
        $number = $this->placeOrder($this->checkoutBody($total, [
            'payment_method' => $payment, 'shipping_method_id' => $method, 'address' => $this->inlineAddress(),
        ]))->assertCreated()->json('data.order.number');
        $this->staff();

        return Order::query()->withoutGlobalScopes()->where('number', $number)->value('id');
    }

    private function processing(string $payment = 'cod'): string
    {
        $id = $this->order($payment);
        $this->act($id, 'process')->assertOk();

        return $id;
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function act(string $orderId, string $action, array $body = []): TestResponse
    {
        return $this->postJson("/api/v1/web-orders/{$orderId}/{$action}", $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    /**
     * @param  list<string>  $ids
     */
    private function bulk(array $ids, ?string $courier = null): TestResponse
    {
        return $this->postJson('/api/v1/web-orders/bulk/courier-booking', ['order_ids' => $ids, 'courier_id' => $courier ?? $this->steadfast], ['Idempotency-Key' => (string) Str::uuid()]);
    }

    private function staff(): void
    {
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
    }

    private function webhook(array $payload, ?string $token = null): TestResponse
    {
        $token ??= Courier::query()->withoutGlobalScopes()->find($this->steadfast)->webhook_token;

        return $this->postJson("/api/v1/courier-webhooks/{$this->steadfast}", $payload, ['Authorization' => "Bearer {$token}"]);
    }

    private function shipment(string $orderId): Shipment
    {
        return Shipment::query()->withoutGlobalScopes()->where('order_id', $orderId)->firstOrFail();
    }

    public function test_courier_api_settings_keys_are_write_only(): void
    {
        $this->fakeSteadfast();
        $list = collect($this->getJson('/api/v1/shipping/couriers')->assertOk()->json('data'))->keyBy('name');
        $steadfast = $list['Steadfast'];
        $this->assertSame(['steadfast', true], [$steadfast['provider'], $steadfast['api_connected']]);
        $this->assertSame(url("/api/v1/courier-webhooks/{$this->steadfast}"), $steadfast['webhook']['url']);
        $this->assertSame(48, strlen($steadfast['webhook']['token']));
        $this->assertNull($list['Bike boy']['webhook']);
        $this->assertFalse($list['Bike boy']['api_connected']);
        $raw = $this->getJson('/api/v1/shipping/couriers')->getContent();
        $this->assertStringNotContainsString('key-123', $raw);
        $this->assertStringNotContainsString('secret-456', $raw);
        // Encrypted at rest.
        $this->assertStringNotContainsString('key-123', (string) Courier::query()->withoutGlobalScopes()->whereKey($this->steadfast)->toBase()->value('api_key'));

        // Linking needs both keys; changing other fields keeps them.
        $this->postJson('/api/v1/shipping/couriers', ['name' => 'Half', 'provider' => 'steadfast', 'api_key' => 'k'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['api_key']]]);
        $this->postJson('/api/v1/shipping/couriers', ['name' => 'Bad', 'provider' => 'redx'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['provider']]]);
        $this->patchJson("/api/v1/shipping/couriers/{$this->steadfast}", ['phone' => '09678'])->assertOk()->assertJsonPath('data.api_connected', true);
        $this->patchJson("/api/v1/shipping/couriers/{$this->steadfast}", ['api_key' => 'key-new'])->assertOk();
        $this->assertSame('key-new', Courier::query()->withoutGlobalScopes()->find($this->steadfast)->api_key);

        $this->postJson("/api/v1/shipping/couriers/{$this->steadfast}/test-connection")->assertOk()->assertJsonPath('data.balance', '1250');
        Http::assertSent(fn (HttpRequest $r) => $r->url() === self::API.'get_balance' && $r->header('Api-Key') === ['key-new'] && $r->header('Secret-Key') === ['secret-456']);
        $this->postJson("/api/v1/shipping/couriers/{$this->manual}/test-connection")->assertStatus(422)->assertJsonPath('error.code', 'COURIER_NOT_CONNECTED');

        // Unlinking clears the keys and the webhook token.
        $this->patchJson("/api/v1/shipping/couriers/{$this->steadfast}", ['provider' => null])->assertOk()
            ->assertJsonPath('data.api_connected', false)->assertJsonPath('data.webhook', null);
        $c = Courier::query()->withoutGlobalScopes()->find($this->steadfast);
        $this->assertSame([null, null, null], [$c->api_key, $c->secret_key, $c->webhook_token]);
    }

    public function test_pickup_request_for_one_order_books_and_ships_it(): void
    {
        $this->fakeSteadfast();
        $id = $this->processing();
        $order = Order::query()->withoutGlobalScopes()->find($id);

        $this->act($id, 'courier-booking', ['courier_id' => $this->manual])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['courier_id']]]);
        Http::assertNothingSent();

        $doc = $this->act($id, 'courier-booking', ['courier_id' => $this->steadfast])->assertOk()->json('data');
        $this->assertSame('shipped', $doc['status']);
        $this->assertSame(['SF9001', '9001', 'in_review', 'Booked, under review'], [
            $doc['shipment']['tracking_number'], $doc['shipment']['consignment_id'], $doc['shipment']['courier_status'], $doc['shipment']['courier_status_label'],
        ]);
        $this->assertSame('https://steadfast.com.bd/t/SF9001', $doc['shipment']['tracking_url']);
        $this->assertContains('sync_courier_status', $doc['allowed_actions']);
        $this->assertSame((string) $order->total, $doc['shipment']['cod_amount']);

        Http::assertSent(function (HttpRequest $r) use ($order) {
            return $r->url() === self::API.'create_order' && $r->method() === 'POST'
                && $r->header('Api-Key') === ['key-123'] && $r->header('Secret-Key') === ['secret-456']
                && $r['invoice'] === $order->number && $r['cod_amount'] === (string) $order->total
                && preg_match('/^01\d{9}$/', $r['recipient_phone']) === 1
                && str_contains($r['recipient_address'], 'Dhaka') && str_contains($r['item_description'], 'x ');
        });

        // Booked once: a second request is refused before the courier is asked.
        $this->act($id, 'courier-booking', ['courier_id' => $this->steadfast])->assertStatus(422)->assertJsonPath('error.code', 'INVALID_STATUS_TRANSITION');
        Http::assertSentCount(1);
    }

    public function test_courier_refusal_leaves_the_order_processing(): void
    {
        $calls = 0;
        $this->fakeSteadfast(function () use (&$calls) {
            return ++$calls === 1
                ? Http::response(['status' => 400, 'message' => 'Invalid recipient phone.', 'errors' => ['recipient_phone' => ['The recipient phone must be 11 digits.']]], 200)
                : Http::response(['message' => 'Unauthenticated.'], 401);
        });
        $id = $this->processing();

        $this->act($id, 'courier-booking', ['courier_id' => $this->steadfast])->assertStatus(422)
            ->assertJsonPath('error.code', 'COURIER_API_ERROR')
            ->assertJsonPath('error.message', fn (string $m) => str_contains($m, 'The recipient phone must be 11 digits.'));
        $this->assertSame('processing', Order::query()->withoutGlobalScopes()->find($id)->status->value);
        $this->assertFalse(Shipment::query()->withoutGlobalScopes()->where('order_id', $id)->exists());

        $this->act($id, 'courier-booking', ['courier_id' => $this->steadfast])->assertStatus(422)->assertJsonPath('error.message', fn (string $m) => str_contains($m, 'did not accept the API keys'));
    }

    public function test_bulk_pickup_request_reports_each_order(): void
    {
        $this->fakeSteadfast();
        $a = $this->processing();
        $paid = $this->order('bank_transfer');
        $this->act($paid, 'confirm-payment', ['reference' => 'BANK-1'])->assertOk();
        $this->act($paid, 'process')->assertOk();
        $confirmed = $this->order();
        $unknown = (string) Str::uuid();

        $this->bulk(array_fill(0, 21, $unknown))->assertStatus(422);
        $this->bulk([$a], $this->manual)->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['courier_id']]]);

        $result = $this->bulk([$a, $confirmed, $unknown, $paid])->assertOk()->json('data');
        $this->assertSame([2, 2], [$result['succeeded'], $result['failed']]);
        $this->assertSame([true, false, false, true], array_column($result['results'], 'ok'));
        $this->assertSame(['INVALID_STATUS_TRANSITION', 'NOT_FOUND'], [$result['results'][1]['error_code'], $result['results'][2]['error_code']]);
        $this->assertSame(['SF9001', '9001'], [$result['results'][0]['tracking_number'], $result['results'][0]['consignment_id']]);
        Http::assertSentCount(2);

        // A paid (bank transfer) order is booked with nothing to collect.
        $this->assertSame('0.00', (string) $this->shipment($paid)->cod_amount);
        $this->assertSame(['shipped', 'confirmed', 'shipped'], array_map(fn ($id) => Order::query()->withoutGlobalScopes()->find($id)->status->value, [$a, $confirmed, $paid]));

        // Another organization cannot use this courier nor see these orders.
        $this->openStore('Other Shop', 'other.example.test');
        $this->bulk([$a])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['courier_id']]]);
    }

    public function test_webhook_records_delivery_and_returns_once(): void
    {
        $this->fakeSteadfast();
        $a = $this->processing();
        $b = $this->processing();
        $this->bulk([$a, $b])->assertOk()->assertJsonPath('data.succeeded', 2);
        $consignmentA = $this->shipment($a)->consignment_id;
        $consignmentB = $this->shipment($b)->consignment_id;

        $this->app['auth']->forgetGuards();
        $this->webhook(['consignment_id' => $consignmentA, 'status' => 'delivered'], 'wrong')->assertUnauthorized();
        $this->postJson("/api/v1/courier-webhooks/{$this->steadfast}", ['consignment_id' => $consignmentA, 'status' => 'delivered'])->assertUnauthorized();
        $this->assertSame('shipped', Order::query()->withoutGlobalScopes()->find($a)->status->value);

        $payload = ['consignment_id' => (int) $consignmentA, 'invoice' => 'x', 'status' => 'delivered', 'cod_amount' => 100, 'updated_at' => now()->toIso8601String()];
        $this->webhook($payload)->assertOk()->assertJsonPath('data.applied', true);
        $order = Order::query()->withoutGlobalScopes()->find($a);
        $this->assertSame(['delivered', 'delivered', 'delivered'], [$order->status->value, $this->shipment($a)->status->value, $this->shipment($a)->courier_status]);
        // Pinned by status: rows written in the same second tie on created_at.
        $change = OrderStatusChange::query()->withoutGlobalScopes()->where('order_id', $a)->where('to_status', 'delivered')->first();
        $this->assertSame(['system', null], [$change->actor_type, $change->actor_user_id]);
        $this->assertSame('Steadfast: Delivered', ShipmentEvent::query()->withoutGlobalScopes()->where('shipment_id', $this->shipment($a)->id)->where('status', 'delivered')->value('note'));

        // The same update again, a tracking message and an unknown consignment change nothing.
        $this->webhook($payload)->assertOk()->assertJsonPath('data.applied', false);
        $this->webhook(['notification_type' => 'tracking_update', 'consignment_id' => $consignmentA, 'tracking_message' => 'At hub'])->assertOk()->assertJsonPath('data.applied', false);
        $this->webhook(['consignment_id' => '1', 'status' => 'delivered'])->assertOk()->assertJsonPath('data.applied', false);
        $this->assertSame(2, ShipmentEvent::query()->withoutGlobalScopes()->where('shipment_id', $this->shipment($a)->id)->count());

        // Cancelled by the courier: the parcel comes back and the unpaid order may be cancelled.
        $this->webhook(['consignment_id' => $consignmentB, 'status' => 'cancelled'])->assertOk();
        $this->assertSame(['shipped', 'returned'], [Order::query()->withoutGlobalScopes()->find($b)->status->value, $this->shipment($b)->status->value]);
        $this->assertSame('cancelled', $this->shipment($b)->courier_status);
    }

    public function test_scheduled_status_check_and_check_now(): void
    {
        $this->fakeSteadfast();
        $a = $this->processing();
        $this->act($a, 'courier-booking', ['courier_id' => $this->steadfast])->assertOk();
        $manual = $this->processing();
        $this->act($manual, 'ship', ['courier_id' => $this->manual, 'tracking_number' => 'X1'])->assertOk();

        // Just booked: read an hour ago at the earliest.
        $this->artisan('orders:courier-sync')->expectsOutputToContain('Checked 0 parcel(s)')->assertSuccessful();
        Shipment::query()->withoutGlobalScopes()->where('order_id', $a)->update(['courier_synced_at' => now()->subHours(2)]);
        $this->artisan('orders:courier-sync')->expectsOutputToContain('Checked 1 parcel(s): 1 changed, 0 failed.')->assertSuccessful();
        $this->assertSame(['in_transit', 'pending'], [$this->shipment($a)->status->value, $this->shipment($a)->courier_status]);
        Http::assertSent(fn (HttpRequest $r) => $r->url() === self::API.'status_by_cid/'.$this->shipment($a)->consignment_id);

        // Check now from the order page; a parcel shipped by hand has nothing to check.
        $this->act($a, 'shipment/sync')->assertOk()->assertJsonPath('data.shipment.courier_status_label', 'On the way');
        $this->act($manual, 'shipment/sync')->assertStatus(422)->assertJsonPath('error.code', 'SHIPMENT_NOT_BOOKED');
        $this->assertSame(1, ShipmentEvent::query()->withoutGlobalScopes()->where('shipment_id', $this->shipment($a)->id)->where('status', 'in_transit')->count());
    }
}
