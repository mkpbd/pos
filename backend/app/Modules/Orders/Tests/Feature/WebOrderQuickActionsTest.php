<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * WO4: "Delivered without a courier" (processing → delivered, no shipment) and the bulk
 * Shipped / Delivered / Delivered without a courier / Delete steps. Pickup orders are refused
 * in ClickAndCollectTest.
 */
class WebOrderQuickActionsTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private string $courier;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
        $this->staff();
        $this->courier = $this->postJson('/api/v1/shipping/couriers', ['name' => 'Pathao'])->assertCreated()->json('data.id');
    }

    /**
     * A guest COD order, confirmed (and processing when asked); staff are signed in afterwards.
     */
    private function order(bool $processing = true, string $payment = 'cod'): string
    {
        $this->clearBrowser();
        $this->addToCart('SHIRT', 1);
        $total = $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'shipping_method_id' => $this->methods['inside'], 'payment_method' => $payment])->json('data.total');
        $number = $this->placeOrder($this->checkoutBody($total, ['payment_method' => $payment]))->assertCreated()->json('data.order.number');
        $this->staff();
        $id = Order::query()->withoutGlobalScopes()->where('number', $number)->value('id');
        if ($processing) {
            $this->send("{$id}/process")->assertOk()->assertJsonPath('data.status', 'processing');
        }

        return $id;
    }

    private function staff(): void
    {
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function send(string $uri, array $body = []): TestResponse
    {
        return $this->postJson("/api/v1/web-orders/{$uri}", $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    private function statusOf(string $id): string
    {
        return Order::query()->withoutGlobalScopes()->findOrFail($id)->status->value;
    }

    public function test_a_processing_order_is_delivered_without_a_courier(): void
    {
        $id = $this->order();
        $this->assertContains('deliver_direct', $this->getJson("/api/v1/web-orders/{$id}")->json('data.allowed_actions'));

        $done = $this->send("{$id}/deliver-direct")->assertOk()->json('data');
        $this->assertSame('delivered', $done['status']);
        $this->assertNotNull($done['delivered_at']);
        $this->assertNotContains('deliver_direct', $done['allowed_actions']);
        // The unpaid COD order is paid afterwards, as after a courier delivery.
        $this->assertContains('record_cod_payment', $done['allowed_actions']);
        $last = end($done['history']);
        $this->assertSame(['processing', 'delivered', 'Delivered without a courier'], [$last['from_status'], $last['status'], $last['note']]);
        $this->assertFalse(Shipment::query()->withoutGlobalScopes()->where('order_id', $id)->exists());
        $this->assertSame(1, AuditLog::query()->withoutGlobalScopes()->where('subject_id', $id)->where('action', 'web_order.delivered_direct')->count());

        // Once delivered, not again.
        $this->send("{$id}/deliver-direct")->assertStatus(422)->assertJsonPath('error.code', 'INVALID_STATUS_TRANSITION');

        // A note of its own; only processing orders.
        $own = $this->order();
        $this->send("{$own}/deliver-direct", ['note' => '  Own rider Karim  '])->assertOk()->assertJsonPath('data.status', 'delivered');
        $this->assertSame('Own rider Karim', collect($this->getJson("/api/v1/web-orders/{$own}")->json('data.history'))->last()['note']);
        $confirmed = $this->order(false);
        $this->assertNotContains('deliver_direct', $this->getJson("/api/v1/web-orders/{$confirmed}")->json('data.allowed_actions'));
        $this->send("{$confirmed}/deliver-direct")->assertStatus(422)->assertJsonPath('error.code', 'INVALID_STATUS_TRANSITION');
        $this->assertSame('confirmed', $this->statusOf($confirmed));
    }

    public function test_bulk_ship_deliver_and_deliver_without_a_courier_run_order_by_order(): void
    {
        $a = $this->order();
        $b = $this->order();
        $c = $this->order(false);
        $unknown = (string) Str::uuid();

        $this->send('bulk/ship', ['order_ids' => [$a]])->assertStatus(422)->assertJsonPath('error.code', 'VALIDATION_FAILED');
        // An unknown courier changes nothing.
        $this->send('bulk/ship', ['order_ids' => [$a, $b], 'courier_id' => (string) Str::uuid()])->assertStatus(422);
        $this->assertSame(['processing', 'processing'], [$this->statusOf($a), $this->statusOf($b)]);

        $answer = $this->send('bulk/ship', ['order_ids' => [$a, $c, $unknown], 'courier_id' => $this->courier])->assertOk()->json('data');
        $this->assertSame([1, 2], [$answer['succeeded'], $answer['failed']]);
        $this->assertSame([null, 'INVALID_STATUS_TRANSITION', 'NOT_FOUND'], array_map(fn (array $r) => $r['error_code'] ?? null, $answer['results']));
        $shipment = Shipment::query()->withoutGlobalScopes()->where('order_id', $a)->sole();
        $this->assertSame(['Pathao', null], [$shipment->courier_name, $shipment->tracking_number]);

        $answer = $this->send('bulk/deliver', ['order_ids' => [$a, $b]])->assertOk()->json('data');
        $this->assertSame([1, 1], [$answer['succeeded'], $answer['failed']]);
        $this->assertSame(['delivered', 'processing'], [$this->statusOf($a), $this->statusOf($b)]);

        $answer = $this->send('bulk/deliver-direct', ['order_ids' => [$b, $a, $c]])->assertOk()->json('data');
        $this->assertSame([1, 2], [$answer['succeeded'], $answer['failed']]);
        $this->assertSame(['delivered', 'delivered', 'confirmed'], [$this->statusOf($b), $this->statusOf($a), $this->statusOf($c)]);
        $this->assertFalse(Shipment::query()->withoutGlobalScopes()->where('order_id', $b)->exists());
    }

    public function test_bulk_delete_removes_only_clean_cancelled_orders(): void
    {
        $clean = $this->order(false);
        $open = $this->order(false);
        $this->send("{$clean}/cancel", ['reason' => 'Fake'])->assertOk();

        $this->send('bulk/delete', ['order_ids' => []])->assertStatus(422);
        $answer = $this->send('bulk/delete', ['order_ids' => [$clean, $open]])->assertOk()->json('data');
        $this->assertSame([1, 1], [$answer['succeeded'], $answer['failed']]);
        $this->assertSame('ORDER_HAS_HISTORY', $answer['results'][1]['error_code']);
        $this->assertFalse(Order::query()->withoutGlobalScopes()->whereKey($clean)->exists());
        $this->assertSame('confirmed', $this->statusOf($open));
        $this->assertSame(1, AuditLog::query()->withoutGlobalScopes()->where('subject_id', $clean)->where('action', 'web_order.deleted')->count());
    }

    public function test_permissions_and_isolation(): void
    {
        $id = $this->order();
        $cashier = $this->createUserWithRole($this->tenant['organization'], SystemRole::Cashier, [$this->tenant['store']->branch_id]);

        $this->actingAsUser($cashier);
        $this->send("{$id}/deliver-direct")->assertForbidden();
        foreach (['bulk/deliver', 'bulk/deliver-direct', 'bulk/delete'] as $uri) {
            $this->send($uri, ['order_ids' => [$id]])->assertForbidden();
        }
        $this->send('bulk/ship', ['order_ids' => [$id], 'courier_id' => $this->courier])->assertForbidden();

        $this->staff();
        $this->postJson("/api/v1/web-orders/{$id}/deliver-direct")->assertStatus(428);
        $this->postJson('/api/v1/web-orders/bulk/deliver-direct', ['order_ids' => [$id]])->assertStatus(428);

        // Another organization sees none of it.
        $this->openStore('Other Shop', 'other.example.test');
        $this->send("{$id}/deliver-direct")->assertNotFound();
        $answer = $this->send('bulk/deliver-direct', ['order_ids' => [$id]])->assertOk()->json('data');
        $this->assertSame('NOT_FOUND', $answer['results'][0]['error_code']);
        $this->assertSame('processing', $this->statusOf($id));
    }
}
