<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shipping\Infrastructure\Couriers\PathaoClient;
use App\Modules\Shipping\Infrastructure\EloquentCourierGateway;
use App\Modules\Shipping\Infrastructure\Models\Courier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SHIP2: couriers linked to the Pathao API: settings (store id, sandbox), the connection
 * test, pickup requests with a cached token, Pathao's signed webhook and the status check.
 */
class PathaoCourierTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const API = 'https://api-hermes.pathao.com/aladdin/api/v1/';

    private const SANDBOX = 'https://courier-api-sandbox.pathao.com/aladdin/api/v1/';

    private string $pathao;

    private int $consignment = 7000;

    private int $logins = 0;

    /** @var list<int> HTTP statuses the next `orders` calls answer with before succeeding */
    private array $orderFailures = [];

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        Cache::flush();
        config(['services.pathao.base_url' => 'https://api-hermes.pathao.com', 'services.pathao.sandbox_url' => 'https://courier-api-sandbox.pathao.com']);
        $this->buildShop();
        $this->staff();
        $this->pathao = $this->postJson('/api/v1/shipping/couriers', [
            'name' => 'Pathao', 'provider' => 'pathao', 'api_key' => 'client-1', 'secret_key' => 'secret-1', 'store_id' => 501,
        ])->assertCreated()->json('data.id');
    }

    /** Live and sandbox hosts answer alike; tests assert which one was called. */
    private function fakePathao(string $infoStatus = 'In_Transit'): void
    {
        Http::fake(function (HttpRequest $request) use ($infoStatus) {
            $base = str_starts_with($request->url(), self::SANDBOX) ? self::SANDBOX : self::API;
            if (! str_starts_with($request->url(), $base)) {
                return Http::response(['message' => 'wrong host'], 404);
            }
            $path = substr($request->url(), strlen($base));
            if ($path === 'external/login') {
                $this->logins++;

                return $request['client_secret'] === 'secret-1'
                    ? Http::response(['token_type' => 'Bearer', 'expires_in' => 432000, 'access_token' => 'tok-'.$this->logins])
                    : Http::response(['message' => 'Unauthorized'], 401);
            }
            if ($path === 'stores') {
                return Http::response(['code' => 200, 'data' => ['data' => [
                    ['store_id' => 501, 'store_name' => 'Main shop', 'is_default_store' => true],
                    ['store_id' => 502, 'store_name' => 'Warehouse', 'is_default_store' => false],
                ]]]);
            }
            if ($path === 'orders' && $request->method() === 'POST') {
                if ($this->orderFailures !== []) {
                    return Http::response(['message' => 'Unauthenticated.'], array_shift($this->orderFailures));
                }
                $id = 'DL'.(++$this->consignment);

                return Http::response(['message' => 'Order Created Successfully', 'type' => 'success', 'code' => 200, 'data' => [
                    'consignment_id' => $id, 'merchant_order_id' => $request['merchant_order_id'], 'order_status' => 'Pending', 'delivery_fee' => 80,
                ]], 200);
            }
            if (preg_match('#^orders/([^/]+)/info$#', $path, $m) === 1) {
                return Http::response(['code' => 200, 'data' => ['consignment_id' => $m[1], 'order_status' => $infoStatus]]);
            }

            return Http::response(['message' => 'not found'], 404);
        });
    }

    private function processing(): string
    {
        $this->clearBrowser();
        $this->addToCart('RICE', 2);
        $method = $this->methods['inside'];
        $total = $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'shipping_method_id' => $method, 'payment_method' => 'cod'])->json('data.total');
        $number = $this->placeOrder($this->checkoutBody($total, [
            'payment_method' => 'cod', 'shipping_method_id' => $method, 'address' => $this->inlineAddress(),
        ]))->assertCreated()->json('data.order.number');
        $this->staff();
        $id = Order::query()->withoutGlobalScopes()->where('number', $number)->value('id');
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

    private function staff(): void
    {
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function webhook(array $payload, ?string $signature = null): TestResponse
    {
        $signature ??= Courier::query()->withoutGlobalScopes()->find($this->pathao)->webhook_token;

        return $this->postJson("/api/v1/courier-webhooks/{$this->pathao}", $payload, ['X-Pathao-Signature' => $signature]);
    }

    private function shipment(string $orderId): Shipment
    {
        return Shipment::query()->withoutGlobalScopes()->where('order_id', $orderId)->firstOrFail();
    }

    public function test_pathao_settings_need_a_store_and_the_test_checks_it(): void
    {
        $this->fakePathao();
        $courier = collect($this->getJson('/api/v1/shipping/couriers')->assertOk()->json('data'))->firstWhere('id', $this->pathao);
        $this->assertSame(['pathao', true, 501, false], [$courier['provider'], $courier['api_connected'], $courier['store_id'], $courier['sandbox']]);
        $this->assertArrayNotHasKey('api_key', $courier);
        $this->assertNotNull($courier['webhook']['token']);

        $this->postJson('/api/v1/shipping/couriers', ['name' => 'No store', 'provider' => 'pathao', 'api_key' => 'a', 'secret_key' => 'b'])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['store_id']]]);

        // Switching a Steadfast courier to Pathao drops the Steadfast keys: new ones are needed.
        $steadfast = $this->postJson('/api/v1/shipping/couriers', ['name' => 'SF', 'provider' => 'steadfast', 'api_key' => 'k', 'secret_key' => 's'])->assertCreated()->json('data.id');
        $this->patchJson("/api/v1/shipping/couriers/{$steadfast}", ['provider' => 'pathao', 'store_id' => 501])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['api_key']]]);

        $this->postJson("/api/v1/shipping/couriers/{$this->pathao}/test-connection")->assertOk()
            ->assertJsonPath('data.ok', true)->assertJsonPath('data.store_name', 'Main shop');
        $this->patchJson("/api/v1/shipping/couriers/{$this->pathao}", ['store_id' => 999])->assertOk()->assertJsonPath('data.store_id', 999);
        $this->postJson("/api/v1/shipping/couriers/{$this->pathao}/test-connection")->assertStatus(422)
            ->assertJsonPath('error.code', 'COURIER_API_ERROR')
            ->assertJsonPath('error.message', fn (string $m) => str_contains($m, '501 (Main shop), 502 (Warehouse)'));

        // A wrong secret is reported as such; the sandbox switch moves the calls to Pathao's sandbox.
        $this->patchJson("/api/v1/shipping/couriers/{$this->pathao}", ['secret_key' => 'nope', 'store_id' => 501])->assertOk();
        $this->postJson("/api/v1/shipping/couriers/{$this->pathao}/test-connection")->assertStatus(422)
            ->assertJsonPath('error.message', 'Pathao did not accept the client id and secret.');
        $this->patchJson("/api/v1/shipping/couriers/{$this->pathao}", ['secret_key' => 'secret-1', 'sandbox' => true])->assertOk()->assertJsonPath('data.sandbox', true);
        $this->postJson("/api/v1/shipping/couriers/{$this->pathao}/test-connection")->assertOk();
        Http::assertSent(fn (HttpRequest $r) => $r->url() === self::SANDBOX.'stores');
    }

    public function test_pickup_request_books_with_a_cached_token_and_ships(): void
    {
        $this->fakePathao();
        $a = $this->processing();
        $b = $this->processing();
        $due = Order::query()->withoutGlobalScopes()->find($a)->total;

        $this->act($a, 'courier-booking', ['courier_id' => $this->pathao, 'note' => 'Call first'])->assertOk()
            ->assertJsonPath('data.status', 'shipped')
            ->assertJsonPath('data.shipment.consignment_id', 'DL7001')
            ->assertJsonPath('data.shipment.tracking_number', 'DL7001')
            ->assertJsonPath('data.shipment.courier_status', 'pending');
        Http::assertSent(function (HttpRequest $r) use ($a, $due) {
            return $r->url() === self::API.'orders' && $r->method() === 'POST'
                && $r->header('Authorization') === ['Bearer tok-1']
                && $r['store_id'] === 501 && $r['delivery_type'] === 48 && $r['item_type'] === 2
                && $r['item_quantity'] === 2 && $r['special_instruction'] === 'Call first'
                && $r['amount_to_collect'] === (int) $due
                && $r['merchant_order_id'] === Order::query()->withoutGlobalScopes()->find($a)->number
                && preg_match('/^01\d{9}$/', $r['recipient_phone']) === 1;
        });

        // The token is reused; an expired one (401) is replaced once and the booking goes through.
        $this->orderFailures = [401];
        $this->act($b, 'courier-booking', ['courier_id' => $this->pathao])->assertOk()->assertJsonPath('data.shipment.consignment_id', 'DL7002');
        $this->assertSame(2, $this->logins);
        Http::assertSent(fn (HttpRequest $r) => $r->url() === self::API.'orders' && $r->header('Authorization') === ['Bearer tok-2']);
    }

    public function test_cod_with_paisa_is_refused_before_calling_pathao(): void
    {
        Http::fake();
        try {
            (new PathaoClient('client-1', 'secret-1'))->createOrder(501, [
                'invoice' => 'W-1', 'recipient_name' => 'A', 'recipient_phone' => '01711111111',
                'recipient_address' => 'House 1, Road 2, Dhaka', 'cod_amount' => '120.50',
            ]);
            $this->fail('Expected a refusal.');
        } catch (BusinessRuleViolation $e) {
            $this->assertSame('COURIER_API_ERROR', $e->errorCode);
            $this->assertStringContainsString('whole taka', $e->getMessage());
        }
        Http::assertNothingSent();
    }

    public function test_signed_webhook_handshake_and_status_updates(): void
    {
        $this->fakePathao();
        $a = $this->processing();
        $b = $this->processing();
        $this->act($a, 'courier-booking', ['courier_id' => $this->pathao])->assertOk();
        $this->act($b, 'courier-booking', ['courier_id' => $this->pathao])->assertOk();
        $consignmentA = $this->shipment($a)->consignment_id;
        $consignmentB = $this->shipment($b)->consignment_id;

        $this->app['auth']->forgetGuards();
        $this->webhook(['event' => 'order.delivered', 'consignment_id' => $consignmentA], 'wrong')->assertUnauthorized();
        $this->postJson("/api/v1/courier-webhooks/{$this->pathao}", ['event' => 'order.delivered', 'consignment_id' => $consignmentA], ['Authorization' => 'Bearer '.Courier::query()->withoutGlobalScopes()->find($this->pathao)->webhook_token])->assertUnauthorized();

        // Pathao's setup check: 202 with its integration header, nothing applied.
        $this->webhook(['event' => 'webhook_integration'])->assertStatus(202)
            ->assertHeader('X-Pathao-Merchant-Webhook-Integration-Secret', EloquentCourierGateway::PATHAO_INTEGRATION_SECRET)
            ->assertJsonPath('data.applied', false);

        $this->webhook(['event' => 'order.picked', 'consignment_id' => $consignmentA, 'merchant_order_id' => 'x', 'order_status' => 'Picked'])->assertStatus(202)->assertJsonPath('data.applied', true);
        $this->assertSame(['in_transit', 'picked'], [$this->shipment($a)->status->value, $this->shipment($a)->courier_status]);
        $this->webhook(['event' => 'order.delivered', 'consignment_id' => $consignmentA])->assertStatus(202)->assertJsonPath('data.applied', true);
        $this->assertSame('delivered', Order::query()->withoutGlobalScopes()->find($a)->status->value);

        // A generic `order.updated` carries the step in `order_status`.
        $this->webhook(['event' => 'order.updated', 'consignment_id' => $consignmentB, 'order_status' => 'Return'])->assertStatus(202)->assertJsonPath('data.applied', true);
        $this->assertSame(['returned', 'return'], [$this->shipment($b)->status->value, $this->shipment($b)->courier_status]);
    }

    public function test_status_check_reads_the_order_info(): void
    {
        $this->fakePathao('In_Transit');
        $a = $this->processing();
        $this->act($a, 'courier-booking', ['courier_id' => $this->pathao])->assertOk();

        $this->act($a, 'shipment/sync')->assertOk()
            ->assertJsonPath('data.shipment.courier_status', 'in_transit')
            ->assertJsonPath('data.shipment.courier_status_label', 'On the way');
        $this->assertSame('in_transit', $this->shipment($a)->status->value);
        Http::assertSent(fn (HttpRequest $r) => $r->url() === self::API.'orders/'.$this->shipment($a)->consignment_id.'/info');
    }
}
