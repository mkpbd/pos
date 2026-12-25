<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\Inventory\Infrastructure\Models\StockMovement;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * WO1: web orders back to pending (one and in bulk), bulk cancel, and deleting a clean
 * cancelled order for good.
 */
class WebOrderActionsTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
    }

    /**
     * Places a guest order and returns its id (staff are signed in again afterwards).
     */
    private function order(string $payment = 'cod', int $shirts = 1): string
    {
        $this->clearBrowser();
        $this->addToCart('SHIRT', $shirts);
        $total = $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'shipping_method_id' => $this->methods['inside'], 'payment_method' => $payment])->json('data.total');
        $number = $this->placeOrder($this->checkoutBody($total, ['payment_method' => $payment]))->assertCreated()->json('data.order.number');
        $this->staff();

        return Order::query()->withoutGlobalScopes()->where('number', $number)->value('id');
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

    private function shirtStock(): string
    {
        return (string) StockLevel::query()->withoutGlobalScopes()->where('variant_id', $this->v['SHIRT'])->value('quantity');
    }

    public function test_a_confirmed_or_processing_order_goes_back_to_pending(): void
    {
        $id = $this->order();
        $stock = $this->shirtStock();
        $this->assertContains('back_to_pending', $this->getJson("/api/v1/web-orders/{$id}")->json('data.allowed_actions'));

        $this->send("{$id}/back-to-pending")->assertStatus(422)->assertJsonPath('error.code', 'VALIDATION_FAILED');
        $back = $this->send("{$id}/back-to-pending", ['reason' => '  Customer asked to wait  '])->assertOk()->json('data');
        $this->assertSame('pending_confirmation', $back['status']);
        $this->assertContains('confirm', $back['allowed_actions']);
        $this->assertNotContains('back_to_pending', $back['allowed_actions']);
        $last = end($back['history']);
        $this->assertSame(['confirmed', 'pending_confirmation', 'Customer asked to wait'], [$last['from_status'], $last['status'], $last['note']]);
        $this->assertSame(1, AuditLog::query()->withoutGlobalScopes()->where('subject_id', $id)->where('action', 'web_order.back_to_pending')->count());
        // The stock stays with the order.
        $this->assertSame($stock, $this->shirtStock());

        // Already pending: refused.
        $this->send("{$id}/back-to-pending", ['reason' => 'Again'])->assertStatus(422)->assertJsonPath('error.code', 'INVALID_STATUS_TRANSITION');

        // Confirmed again, processing, then back once more; confirmed again later.
        $this->send("{$id}/confirm")->assertOk()->assertJsonPath('data.status', 'confirmed');
        $this->send("{$id}/process")->assertOk()->assertJsonPath('data.status', 'processing');
        $this->send("{$id}/back-to-pending", ['reason' => 'Address check'])->assertOk()->assertJsonPath('data.status', 'pending_confirmation');
        $this->send("{$id}/confirm")->assertOk()->assertJsonPath('data.status', 'confirmed');
        $this->assertSame($stock, $this->shirtStock());

        // A cancelled order is not brought back.
        $this->send("{$id}/cancel", ['reason' => 'Fake'])->assertOk();
        $this->send("{$id}/back-to-pending", ['reason' => 'Oops'])->assertStatus(422)->assertJsonPath('error.code', 'INVALID_STATUS_TRANSITION');
    }

    public function test_bulk_back_to_pending_and_bulk_cancel_run_order_by_order(): void
    {
        $a = $this->order();
        $b = $this->order();
        $paid = $this->order('bank_transfer');
        $this->send("{$paid}/confirm-payment", ['reference' => 'TXN-1'])->assertOk()->assertJsonPath('data.payment_status', 'paid');
        $unknown = (string) Str::uuid();

        $this->send('bulk/back-to-pending', ['order_ids' => [$a]])->assertStatus(422)->assertJsonPath('error.code', 'VALIDATION_FAILED');
        $this->send('bulk/back-to-pending', ['order_ids' => ['nope'], 'reason' => 'x'])->assertStatus(422);

        $answer = $this->send('bulk/back-to-pending', ['order_ids' => [$a, $unknown], 'reason' => 'Hold'])->assertOk()->json('data');
        $this->assertSame([1, 1], [$answer['succeeded'], $answer['failed']]);
        $this->assertSame([true, false], array_column($answer['results'], 'ok'));
        $this->assertSame('NOT_FOUND', $answer['results'][1]['error_code']);
        $this->assertSame('pending_confirmation', Order::query()->withoutGlobalScopes()->findOrFail($a)->status->value);

        $before = (float) $this->shirtStock();
        $answer = $this->send('bulk/cancel', ['order_ids' => [$a, $b, $paid], 'reason' => 'Fake orders'])->assertOk()->json('data');
        $this->assertSame([2, 1], [$answer['succeeded'], $answer['failed']]);
        $this->assertSame([$paid, 'ORDER_PAID'], [$answer['results'][2]['id'], $answer['results'][2]['error_code']]);
        foreach ([$a, $b] as $id) {
            $order = Order::query()->withoutGlobalScopes()->findOrFail($id);
            $this->assertSame(['cancelled', 'Fake orders'], [$order->status->value, $order->cancel_reason]);
        }
        $this->assertSame('confirmed', Order::query()->withoutGlobalScopes()->findOrFail($paid)->status->value);
        // Their stock is back.
        $this->assertEquals($before + 2, (float) $this->shirtStock());
        $this->assertSame(2, StockMovement::query()->withoutGlobalScopes()->where('type', 'online_order_cancel')->count());

        // Cancelled orders cannot be cancelled or sent back again.
        $again = $this->send('bulk/cancel', ['order_ids' => [$a], 'reason' => 'Again'])->assertOk()->json('data');
        $this->assertSame(['INVALID_STATUS_TRANSITION', 0], [$again['results'][0]['error_code'], $again['succeeded']]);
    }

    public function test_a_clean_cancelled_order_is_deleted_for_good(): void
    {
        $id = $this->order('cod', 2);
        $this->send("{$id}/cancel", ['reason' => 'Test order'])->assertOk()->assertJsonPath('data.allowed_actions', ['delete']);
        $movements = StockMovement::query()->withoutGlobalScopes()->count();

        $check = $this->getJson("/api/v1/web-orders/{$id}/permanent")->assertOk()->json('data');
        $this->assertSame([true, null, true, [], false], [$check['deletable'], $check['reason'], $check['clean'], $check['history'], $check['holds_stock']]);
        // The check changes nothing.
        $this->assertTrue(Order::query()->withoutGlobalScopes()->whereKey($id)->exists());

        $this->deleteJson("/api/v1/web-orders/{$id}/permanent")->assertNoContent();
        $this->assertFalse(Order::query()->withoutGlobalScopes()->whereKey($id)->exists());
        foreach (['order_lines', 'order_addresses', 'order_status_history'] as $table) {
            $this->assertSame(0, DB::table($table)->where('order_id', $id)->count(), $table);
        }
        // Stock movements are history and stay.
        $this->assertSame($movements, StockMovement::query()->withoutGlobalScopes()->count());
        $audit = AuditLog::query()->withoutGlobalScopes()->where('subject_id', $id)->where('action', 'web_order.deleted')->sole();
        $this->assertSame($this->tenant['admin']->id, $audit->user_id);
        $this->getJson("/api/v1/web-orders/{$id}")->assertNotFound();
        $this->deleteJson("/api/v1/web-orders/{$id}/permanent")->assertNotFound();
    }

    public function test_orders_with_history_are_deleted_only_once_their_number_is_typed(): void
    {
        // WD1: an open order can be deleted too, but not with one click.
        $open = $this->order();
        $check = $this->getJson("/api/v1/web-orders/{$open}/permanent")->assertOk()->json('data');
        $this->assertSame([true, false, 'confirmed'], [$check['deletable'], $check['clean'], $check['status']]);
        $this->deleteJson("/api/v1/web-orders/{$open}/permanent")->assertUnprocessable()->assertJsonValidationErrors(['confirm_number'], 'error.details');
        $this->assertContains('delete', $this->getJson("/api/v1/web-orders/{$open}")->json('data.allowed_actions'));
        $this->assertTrue(Order::query()->withoutGlobalScopes()->whereKey($open)->exists());

        // Paid, then cancelled with a refund: the order goes, its payments stay in the books.
        $paid = $this->order('bank_transfer');
        $this->send("{$paid}/confirm-payment", ['reference' => 'TXN-2'])->assertOk();
        $this->send("{$paid}/cancel", ['reason' => 'Out of stock', 'refund' => ['method' => 'bank_transfer', 'reference' => 'RF-1']])->assertOk()
            ->assertJsonPath('data.status', 'cancelled')->assertJsonPath('data.allowed_actions', ['delete']);
        $check = $this->getJson("/api/v1/web-orders/{$paid}/permanent")->json('data');
        $this->assertSame([['money'], false, false], [$check['history'], $check['holds_stock'], $check['clean']]);
        $payments = DB::table('payments')->where('source_id', $paid)->count();
        $this->assertGreaterThan(0, $payments);
        $number = Order::query()->withoutGlobalScopes()->findOrFail($paid)->number;
        $this->deleteJson("/api/v1/web-orders/{$paid}/permanent", ['confirm_number' => $number])->assertNoContent();
        $this->assertFalse(Order::query()->withoutGlobalScopes()->whereKey($paid)->exists());
        $this->assertSame($payments, DB::table('payments')->where('source_id', $paid)->count());

        // The bulk delete still takes clean cancelled orders only.
        $bulk = $this->send('bulk/delete', ['order_ids' => [$open]])->assertOk()->json('data');
        $this->assertSame(['ORDER_HAS_HISTORY', 0], [$bulk['results'][0]['error_code'], $bulk['succeeded']]);

        // Without the purge flag the history tables still refuse a delete.
        $this->expectException(QueryException::class);
        DB::table('order_status_history')->where('order_id', $open)->delete();
    }

    public function test_permissions_and_isolation(): void
    {
        $id = $this->order();
        $this->send("{$id}/cancel", ['reason' => 'Test'])->assertOk();
        $other = $this->order();
        $cashier = $this->createUserWithRole($this->tenant['organization'], SystemRole::Cashier, [$this->tenant['store']->branch_id]);

        $this->actingAsUser($cashier);
        $this->getJson("/api/v1/web-orders/{$id}/permanent")->assertForbidden();
        $this->deleteJson("/api/v1/web-orders/{$id}/permanent")->assertForbidden();
        $this->send("{$other}/back-to-pending", ['reason' => 'x'])->assertForbidden();
        $this->send('bulk/cancel', ['order_ids' => [$other], 'reason' => 'x'])->assertForbidden();
        $this->send('bulk/back-to-pending', ['order_ids' => [$other], 'reason' => 'x'])->assertForbidden();

        // Idempotency-Key needed on the bulk and single steps.
        $this->staff();
        $this->postJson("/api/v1/web-orders/{$other}/back-to-pending", ['reason' => 'x'])->assertStatus(428);
        $this->postJson('/api/v1/web-orders/bulk/cancel', ['order_ids' => [$other], 'reason' => 'x'])->assertStatus(428);

        // Another organization sees none of it.
        $this->openStore('Other Shop', 'other.example.test');
        $this->getJson("/api/v1/web-orders/{$id}/permanent")->assertNotFound();
        $this->deleteJson("/api/v1/web-orders/{$id}/permanent")->assertNotFound();
        $this->send("{$other}/back-to-pending", ['reason' => 'x'])->assertNotFound();
        $answer = $this->send('bulk/cancel', ['order_ids' => [$other], 'reason' => 'x'])->assertOk()->json('data');
        $this->assertSame('NOT_FOUND', $answer['results'][0]['error_code']);
        $this->assertTrue(Order::query()->withoutGlobalScopes()->whereKey($id)->exists());
        $this->assertSame('confirmed', Order::query()->withoutGlobalScopes()->findOrFail($other)->status->value);
    }
}
