<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\Accounting\Application\Posting\Rules\WebOrderPaymentRule;
use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\Inventory\Infrastructure\Models\StockLevel;
use App\Modules\Inventory\Infrastructure\Models\StockMovement;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * WD1: any web order can be deleted for good — open, shipped, delivered, paid, remitted or
 * returned — once its number is typed. Its own rows go; stock it still holds goes back unless it
 * left with the customer; payments, stock movements and the COD remittance's amounts stay.
 */
class DeleteAnyOrderTest extends TestCase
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

    private function order(int $juice = 1): string
    {
        $this->clearBrowser();
        $this->addToCart('JUICE', $juice);
        $method = $this->methods['inside'];
        $total = $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'shipping_method_id' => $method, 'payment_method' => 'cod'])->json('data.total');
        $number = $this->placeOrder($this->checkoutBody($total, ['payment_method' => 'cod', 'shipping_method_id' => $method, 'address' => $this->inlineAddress()]))
            ->assertCreated()->json('data.order.number');
        $this->staff();

        return Order::query()->withoutGlobalScopes()->where('number', $number)->value('id');
    }

    private function staff(): void
    {
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
    }

    /** @param  array<string, mixed>  $body */
    private function send(string $uri, array $body = []): TestResponse
    {
        return $this->postJson("/api/v1/{$uri}", $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    private function delivered(string $id): void
    {
        $this->send("web-orders/{$id}/process")->assertOk();
        $this->send("web-orders/{$id}/ship", ['courier_id' => $this->courier, 'tracking_number' => 'PTH-'.substr($id, 0, 6)])->assertOk();
        $this->send("web-orders/{$id}/shipment/events", ['status' => 'delivered'])->assertOk();
    }

    private function juice(): string
    {
        return (string) StockLevel::query()->withoutGlobalScopes()->where('variant_id', $this->v['JUICE'])->sum('quantity');
    }

    private function number(string $id): string
    {
        return Order::query()->withoutGlobalScopes()->findOrFail($id)->number;
    }

    public function test_an_open_order_is_deleted_once_its_number_is_typed_and_its_stock_goes_back(): void
    {
        $before = $this->juice();
        $id = $this->order(2);
        $number = $this->number($id);
        $this->assertNotSame($before, $this->juice());
        $this->assertContains('delete', $this->getJson("/api/v1/web-orders/{$id}")->json('data.allowed_actions'));

        $check = $this->getJson("/api/v1/web-orders/{$id}/permanent")->assertOk()->json('data');
        $this->assertSame([true, null, false, 'confirmed', [], true, true], [$check['deletable'], $check['reason'], $check['clean'], $check['status'], $check['history'], $check['holds_stock'], $check['restock']]);
        $this->assertTrue(Order::query()->withoutGlobalScopes()->whereKey($id)->exists(), 'The check changes nothing.');

        $this->deleteJson("/api/v1/web-orders/{$id}/permanent")->assertUnprocessable()->assertJsonValidationErrors(['confirm_number'], 'error.details');
        $this->deleteJson("/api/v1/web-orders/{$id}/permanent", ['confirm_number' => 'WEB-999999'])->assertUnprocessable();
        $this->assertTrue(Order::query()->withoutGlobalScopes()->whereKey($id)->exists());

        $this->deleteJson("/api/v1/web-orders/{$id}/permanent", ['confirm_number' => strtolower($number)])->assertNoContent();
        $this->assertFalse(Order::query()->withoutGlobalScopes()->whereKey($id)->exists());
        $this->assertSame($before, $this->juice(), 'The stock it held is back.');
        $back = StockMovement::query()->withoutGlobalScopes()->where('reference_type', 'online_order_deletion')->sole();
        $this->assertSame([$number, 'online_order_cancel', '2.000'], [$back->reference_number, $back->type->value, (string) $back->quantity]);
        $audit = AuditLog::query()->withoutGlobalScopes()->where('subject_id', $id)->where('action', 'web_order.deleted')->sole();
        $this->assertSame(['confirmed', true], [$audit->old_values['status'], $audit->old_values['restocked']]);
    }

    public function test_a_delivered_remitted_order_goes_and_the_books_keep_its_money(): void
    {
        $id = $this->order();
        $number = $this->number($id);
        $this->delivered($id);
        $remittance = $this->send('cod-remittances', [
            'courier_id' => $this->courier, 'received_at' => now('Asia/Dhaka')->toDateString(), 'method' => 'cash', 'fee_amount' => '10.00', 'order_ids' => [$id],
        ])->assertCreated()->json('data');
        $payments = DB::table('payments')->where('source_id', $id)->pluck('id')->all();
        $this->assertNotEmpty($payments);
        $stock = $this->juice();

        $check = $this->getJson("/api/v1/web-orders/{$id}/permanent")->assertOk()->json('data');
        $this->assertSame(['money', 'shipment', 'remittance'], $check['history']);
        $this->assertSame([false, true, false, $remittance['number']], [$check['clean'], $check['holds_stock'], $check['restock'], $check['remittance']]);

        $this->deleteJson("/api/v1/web-orders/{$id}/permanent", ['confirm_number' => $number])->assertNoContent();
        $this->assertFalse(Order::query()->withoutGlobalScopes()->whereKey($id)->exists());
        $this->assertSame($stock, $this->juice(), 'Delivered stock is not put back by default.');
        $this->assertSame(0, DB::table('shipments')->where('order_id', $id)->count());
        $this->assertSame(0, DB::table('order_lines')->where('order_id', $id)->count());

        // The money stays: payments, and the remittance with the order's number and amount.
        $this->assertSame($payments, DB::table('payments')->where('source_id', $id)->pluck('id')->all());
        $line = $this->getJson("/api/v1/cod-remittances/{$remittance['id']}")->assertOk()->json('data.lines.0');
        $this->assertSame([null, $number, null, null], [$line['order_id'], $line['number'], $line['contact_name'], $line['tracking_number']]);
        $this->assertSame($remittance['gross_amount'], $line['amount']);
        $this->getJson('/api/v1/cod-remittances')->assertOk()->assertJsonPath('data.0.order_count', 1);
        // Its COD payment is still the remittance's, not a payment of its own for the accounts.
        $candidates = app(WebOrderPaymentRule::class)->candidates($this->tenant['organization']->id, now()->subDay()->toDateString())->pluck('source_id')->all();
        $this->assertSame([], array_values(array_intersect($payments, $candidates)));
    }

    public function test_a_returned_order_goes_with_its_return_and_put_back_stock_is_not_counted_twice(): void
    {
        $id = $this->order(2);
        $number = $this->number($id);
        $this->delivered($id);
        $this->send("web-orders/{$id}/record-cod-payment", ['reference' => 'rider'])->assertOk();
        $lineId = $this->getJson("/api/v1/web-orders/{$id}")->json('data.lines.0.id');
        $return = $this->send("web-orders/{$id}/returns", ['reason_code' => 'damaged', 'lines' => [['order_line_id' => $lineId, 'quantity' => 1]]])->assertCreated()->json('data');
        $this->send("web-order-returns/{$return['id']}/approve", ['lines' => [['order_line_id' => $lineId, 'quantity' => 1]]])->assertOk();
        $this->send("web-order-returns/{$return['id']}/receive", ['lines' => [['order_line_id' => $lineId, 'restock' => true]]])->assertOk();
        $afterReturn = $this->juice();

        $this->assertContains('returns', $this->getJson("/api/v1/web-orders/{$id}/permanent")->assertOk()->json('data.history'));
        $this->deleteJson("/api/v1/web-orders/{$id}/permanent", ['confirm_number' => $number, 'restock' => true])->assertNoContent();
        $this->assertSame(0, DB::table('order_returns')->where('order_id', $id)->count());
        // Two left, one came back with the return: only the other one goes back now.
        $this->assertSame(bcadd($afterReturn, '1', 3), $this->juice());
    }
}
