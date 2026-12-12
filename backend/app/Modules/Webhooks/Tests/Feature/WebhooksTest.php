<?php

namespace App\Modules\Webhooks\Tests\Feature;

use App\Modules\Branches\Infrastructure\Models\Branch;
use App\Modules\Inventory\Application\Events\StockFellBelowReorderLevel;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Infrastructure\Http\Outbound\HostResolver;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\System\Application\Actions\PruneRecords;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use App\Modules\Webhooks\Infrastructure\Jobs\DeliverWebhookJob;
use App\Modules\Webhooks\Infrastructure\Models\WebhookDelivery;
use App\Modules\Webhooks\Infrastructure\Models\WebhookEndpoint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * WH1: outbound webhooks — endpoint management (https + public host only, events from the
 * catalog, secret shown once), signed deliveries of sale / stock events, test ping, retry,
 * permission, tenant isolation and retention.
 */
class WebhooksTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    /** @var array<string, list<string>> host => addresses the fake resolver answers */
    public array $dns = [];

    /** @var array{organization: Organization, admin: User, branch: Branch} */
    private array $tenant;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(HostResolver::class, new class($this) implements HostResolver
        {
            public function __construct(private readonly object $test) {}

            public function resolve(string $host): array
            {
                return $this->test->dns[$host] ?? ['93.184.216.34'];
            }
        });
        $this->tenant = $this->provisionTenant();
        $this->actingAsUser($this->tenant['admin']);
    }

    /** @param  array<string, mixed>  $data */
    private function addEndpoint(array $data = []): array
    {
        return $this->postJson('/api/v1/webhooks', $data + [
            'url' => 'https://hooks.example.com/pos',
            'description' => 'Accounting sync',
            'events' => ['sale.completed', 'stock.low'],
        ])->assertCreated()->json('data');
    }

    public function test_an_endpoint_is_added_with_a_secret_shown_once_and_listed_without_it(): void
    {
        $created = $this->addEndpoint();
        $this->assertStringStartsWith('whsec_', $created['secret']);
        $this->assertSame(['sale.completed', 'stock.low'], $created['events']);
        $this->assertTrue($created['is_active']);

        $list = $this->getJson('/api/v1/webhooks')->assertOk();
        $list->assertJsonCount(1, 'data')->assertJsonPath('data.0.url', 'https://hooks.example.com/pos')
            ->assertJsonPath('data.0.secret_hint', 'whsec_…'.substr($created['secret'], -4))
            ->assertJsonPath('data.0.last_delivery', null)
            ->assertJsonPath('meta.max_endpoints', 20);
        $this->assertArrayNotHasKey('secret', $list->json('data.0'));
        $this->assertContains('order.status_changed', array_column($list->json('meta.events'), 'key'));
        // Stored encrypted.
        $this->assertNotSame($created['secret'], DB::table('webhook_endpoints')->where('id', $created['id'])->value('secret'));

        $this->patchJson("/api/v1/webhooks/{$created['id']}", ['events' => ['order.placed'], 'is_active' => false, 'description' => ''])
            ->assertOk()->assertJsonPath('data.events', ['order.placed'])->assertJsonPath('data.is_active', false)->assertJsonPath('data.description', null);

        $rotated = $this->postJson("/api/v1/webhooks/{$created['id']}/secret")->assertOk()->json('data.secret');
        $this->assertNotSame($created['secret'], $rotated);
        $this->assertSame($rotated, WebhookEndpoint::query()->find($created['id'])->secret);
        $this->assertSame(1, DB::table('audit_logs')->where('action', 'webhooks.secret_rotated')->count());

        $this->deleteJson("/api/v1/webhooks/{$created['id']}")->assertNoContent();
        $this->getJson('/api/v1/webhooks')->assertJsonCount(0, 'data');
        $this->assertSame(['webhooks.endpoint_created', 'webhooks.endpoint_deleted', 'webhooks.endpoint_updated', 'webhooks.secret_rotated'],
            DB::table('audit_logs')->where('action', 'like', 'webhooks.%')->orderBy('action')->distinct()->pluck('action')->all());
    }

    public function test_addresses_and_events_are_validated(): void
    {
        $this->postJson('/api/v1/webhooks', ['url' => 'https://hooks.example.com', 'events' => []])->assertStatus(422)->assertJsonValidationErrors(['events'], 'error.details');
        $this->postJson('/api/v1/webhooks', ['url' => 'https://hooks.example.com', 'events' => ['sale.deleted']])->assertStatus(422)->assertJsonValidationErrors(['events.0'], 'error.details');
        $this->postJson('/api/v1/webhooks', ['url' => 'ftp://hooks.example.com', 'events' => ['sale.completed']])->assertStatus(422)->assertJsonValidationErrors(['url'], 'error.details');
        // Plain http, a private address and a name that does not resolve are refused.
        $this->postJson('/api/v1/webhooks', ['url' => 'http://hooks.example.com', 'events' => ['sale.completed']])->assertStatus(422)->assertJsonValidationErrors(['url'], 'error.details');
        $this->dns['intranet.example.com'] = ['10.0.0.5'];
        $this->postJson('/api/v1/webhooks', ['url' => 'https://intranet.example.com/hook', 'events' => ['sale.completed']])->assertStatus(422)->assertJsonValidationErrors(['url'], 'error.details');
        $this->postJson('/api/v1/webhooks', ['url' => 'https://127.0.0.1/hook', 'events' => ['sale.completed']])->assertStatus(422)->assertJsonValidationErrors(['url'], 'error.details');
        $this->dns['gone.example.com'] = [];
        $this->postJson('/api/v1/webhooks', ['url' => 'https://gone.example.com/hook', 'events' => ['sale.completed']])->assertStatus(422)->assertJsonValidationErrors(['url'], 'error.details');
        $this->assertSame(0, WebhookEndpoint::query()->count());

        config(['webhooks.max_endpoints' => 1]);
        $this->addEndpoint();
        $this->postJson('/api/v1/webhooks', ['url' => 'https://hooks.example.com/2', 'events' => ['sale.completed']])->assertStatus(422)->assertJsonPath('error.code', 'WEBHOOK_LIMIT_REACHED');
    }

    public function test_only_webhook_managers_reach_their_own_organizations_endpoints(): void
    {
        $mine = $this->addEndpoint();
        $cashier = $this->createUserWithRole($this->tenant['organization'], SystemRole::Cashier, [$this->tenant['branch']->id]);
        $this->actingAsUser($cashier)->getJson('/api/v1/webhooks')->assertForbidden();
        $this->postJson('/api/v1/webhooks', ['url' => 'https://x.example.com', 'events' => ['sale.completed']])->assertForbidden();

        $other = $this->provisionTenant('Other Shop');
        $this->actingAsUser($other['admin']);
        $this->getJson('/api/v1/webhooks')->assertOk()->assertJsonCount(0, 'data');
        $this->patchJson("/api/v1/webhooks/{$mine['id']}", ['is_active' => false])->assertNotFound();
        $this->postJson("/api/v1/webhooks/{$mine['id']}/test")->assertNotFound();
        $this->getJson("/api/v1/webhooks/{$mine['id']}/deliveries")->assertNotFound();
        $this->deleteJson("/api/v1/webhooks/{$mine['id']}")->assertNotFound();
        $this->assertTrue(WebhookEndpoint::query()->withoutGlobalScopes()->find($mine['id'])->is_active);
    }

    public function test_a_completed_sale_is_delivered_signed_to_subscribed_endpoints_only(): void
    {
        $endpoint = $this->addEndpoint();
        $this->addEndpoint(['url' => 'https://other.example.com/orders', 'events' => ['order.placed']]);
        $this->addEndpoint(['url' => 'https://off.example.com/hook', 'is_active' => false]);
        $org = $this->tenant['organization'];
        $juice = $this->sellable($org, 'Juice', '10.00');
        $store = $this->mainStoreId($org);
        $this->stockUp($store, $juice, '10', '4.00');

        Queue::fake([DeliverWebhookJob::class]);
        $sale = $this->checkout($this->cart($store, [[$juice, '2']], [['cash', '20']]))->assertCreated()->json('data');

        $delivery = WebhookDelivery::query()->sole();
        $this->assertSame([$endpoint['id'], 'sale.completed', 'pending', 0], [$delivery->webhook_endpoint_id, $delivery->event, $delivery->status, $delivery->attempts]);
        Queue::assertPushed(DeliverWebhookJob::class, fn (DeliverWebhookJob $job) => $job->deliveryId === $delivery->id && $job->organizationId === $org->id);
        $payload = $delivery->payload;
        $this->assertSame(['id', 'event', 'created_at', 'organization_id', 'data'], array_keys($payload));
        $this->assertSame([$sale['id'], '20.00', '2.000', '10.00', 'Juice'], [
            $payload['data']['sale']['id'], $payload['data']['sale']['total'], $payload['data']['sale']['lines'][0]['quantity'],
            $payload['data']['sale']['lines'][0]['unit_price'], $payload['data']['sale']['lines'][0]['name'],
        ]);

        Http::fake(['hooks.example.com/*' => Http::response('thanks', 200)]);
        app()->call([new DeliverWebhookJob($org->id, $delivery->id), 'handle']);

        Http::assertSent(function (HttpRequest $request) use ($endpoint, $delivery) {
            [$t, $v1] = array_map(fn ($p) => explode('=', $p, 2)[1], explode(',', $request->header('X-Webhook-Signature')[0]));
            $expected = hash_hmac('sha256', $t.'.'.$request->body(), $endpoint['secret']);

            return $request->url() === 'https://hooks.example.com/pos'
                && $request->method() === 'POST'
                && $request->header('X-Webhook-Event')[0] === 'sale.completed'
                && $request->header('X-Webhook-Id')[0] === $delivery->event_id
                && $request->header('X-Webhook-Delivery')[0] === $delivery->id
                && hash_equals($expected, $v1)
                && json_decode($request->body(), true) === $delivery->payload;
        });
        $delivery->refresh();
        $this->assertSame(['succeeded', 1, 200, 'thanks', null], [$delivery->status, $delivery->attempts, $delivery->response_status, $delivery->response_body, $delivery->error]);
        $this->assertNotNull($delivery->delivered_at);

        // Already delivered: a second run sends nothing.
        app()->call([new DeliverWebhookJob($org->id, $delivery->id), 'handle']);
        Http::assertSentCount(1);

        $this->getJson("/api/v1/webhooks/{$endpoint['id']}/deliveries")->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.status', 'succeeded')->assertJsonMissingPath('data.0.payload');
        $this->getJson("/api/v1/webhooks/deliveries/{$delivery->id}")->assertOk()->assertJsonPath('data.payload.event', 'sale.completed')->assertJsonPath('data.response_body', 'thanks');
        $this->getJson('/api/v1/webhooks')->assertJsonPath('data.0.last_delivery.status', 'succeeded');
    }

    public function test_a_failed_delivery_is_kept_with_the_reason_and_can_be_sent_again(): void
    {
        $endpoint = $this->addEndpoint();
        $org = $this->tenant['organization'];
        $variant = $this->stockedVariant($org, 'Rice', [], '5');

        Http::fake(['hooks.example.com/*' => Http::sequence()->push('down', 503)->push('', 204)]);
        event(new StockFellBelowReorderLevel($org->id, $this->tenant['branch']->id, $this->mainStoreId($org), $variant->id, '3.000', '5.000'));

        $delivery = WebhookDelivery::query()->sole();
        // Sync queue: one try only, so it is final.
        $this->assertSame(['stock.low', 'failed', 1, 503, 'http_503'], [$delivery->event, $delivery->status, $delivery->attempts, $delivery->response_status, $delivery->error]);
        $this->assertSame(['variant_id', 'product_id', 'sku', 'name', 'branch_id', 'store_id', 'quantity', 'reorder_level'], array_keys($delivery->payload['data']));
        $this->assertSame('3.000', $delivery->payload['data']['quantity']);

        $this->getJson("/api/v1/webhooks/{$endpoint['id']}/deliveries?status=failed")->assertJsonCount(1, 'data');
        $this->getJson("/api/v1/webhooks/{$endpoint['id']}/deliveries?status=succeeded")->assertJsonCount(0, 'data');

        $this->patchJson("/api/v1/webhooks/{$endpoint['id']}", ['is_active' => false])->assertOk();
        $this->postJson("/api/v1/webhooks/deliveries/{$delivery->id}/retry")->assertStatus(422)->assertJsonPath('error.code', 'WEBHOOK_ENDPOINT_OFF');
        $this->patchJson("/api/v1/webhooks/{$endpoint['id']}", ['is_active' => true])->assertOk();

        $this->postJson("/api/v1/webhooks/deliveries/{$delivery->id}/retry")->assertOk()->assertJsonPath('data.status', 'succeeded')->assertJsonPath('data.attempts', 2);
        $this->postJson("/api/v1/webhooks/deliveries/{$delivery->id}/retry")->assertStatus(422)->assertJsonPath('error.code', 'WEBHOOK_NOT_FAILED');
    }

    public function test_a_test_ping_is_sent_right_away_and_returns_the_answer(): void
    {
        $endpoint = $this->addEndpoint(['is_active' => false]);
        Http::fake(['hooks.example.com/*' => Http::sequence()->push('{"ok":true}', 200)->push('', 302, ['Location' => 'http://10.0.0.1/'])]);

        $this->postJson("/api/v1/webhooks/{$endpoint['id']}/test")->assertOk()
            ->assertJsonPath('data.event', 'ping')->assertJsonPath('data.status', 'succeeded')
            ->assertJsonPath('data.response_status', 200)->assertJsonPath('data.response_body', '{"ok":true}')
            ->assertJsonPath('data.payload.data.sent_by', $this->tenant['admin']->name);

        // A redirect is not followed; the answer is recorded as a failure.
        $this->postJson("/api/v1/webhooks/{$endpoint['id']}/test")->assertOk()->assertJsonPath('data.status', 'failed')->assertJsonPath('data.error', 'http_302');

        // An endpoint whose name now resolves to a private address is refused at send time.
        $this->dns['hooks.example.com'] = ['192.168.1.20'];
        $this->postJson("/api/v1/webhooks/{$endpoint['id']}/test")->assertOk()->assertJsonPath('data.status', 'failed')->assertJsonPath('data.response_status', null);
        Http::assertSentCount(2);
    }

    public function test_old_deliveries_are_pruned_but_pending_ones_kept(): void
    {
        $endpoint = $this->addEndpoint();
        $make = fn (string $status, int $daysAgo) => WebhookDelivery::query()->create([
            'organization_id' => $this->tenant['organization']->id, 'webhook_endpoint_id' => $endpoint['id'], 'event' => 'ping',
            'event_id' => (string) Str::uuid(), 'payload' => ['event' => 'ping'], 'status' => $status,
        ])->forceFill(['created_at' => now()->subDays($daysAgo)])->save();
        $make('succeeded', 40);
        $make('failed', 40);
        $make('pending', 40);
        $make('succeeded', 5);

        $result = app(PruneRecords::class)(false);
        $this->assertSame(2, $result['webhook_deliveries']);
        $this->assertSame(['pending', 'succeeded'], WebhookDelivery::query()->orderBy('status')->pluck('status')->all());
    }
}
