<?php

namespace App\Modules\Loyalty\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyAccount;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyTransaction;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Application\Actions\OrderWorkflow;
use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Orders\Tests\Concerns\BuildsCustomerOrders;
use App\Modules\Payments\Tests\Concerns\InteractsWithRegisters;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * LOY2: points on web orders — earned once the order is delivered and paid (on the goods, not
 * the delivery fee), taken back pro rata when a return is refunded — and the shopper's points on
 * the storefront account. Shop from BuildsCheckout: Juice 120 + VAT 15 %, Pills 100, Shirt 450,
 * delivery inside Dhaka 60.
 */
class WebOrderPointsTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsCustomerOrders, BuildsOnlineCatalog, InteractsWithRegisters, InteractsWithTenancy, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
    }

    public function test_delivered_and_paid_orders_earn_points_and_refunded_returns_take_them_back(): void
    {
        $this->actingAsUser($this->tenant['admin']);
        $this->putJson('/api/v1/loyalty/settings', ['is_enabled' => true, 'spend_amount' => '100', 'points_per_spend' => 1, 'point_value' => '1.00'])->assertOk();
        $this->registerShopper(self::HOST);

        // Cash on delivery: nothing at delivery, 7 points (goods 714.00 of the 774.00 total) once the cash is recorded.
        $cod = $this->customerOrder(['JUICE' => 3, 'PILLS' => 3]);
        $this->advance($cod, 'delivered');
        $customerId = (string) $this->orderModel($cod)->customer_id;
        $this->assertSame(0, $this->balance($customerId));
        $admin = (string) $this->tenant['admin']->id;
        $this->inTenant($this->tenant['organization'], fn () => app(OrderWorkflow::class)->recordCodPayment($this->orderModel($cod), 'COD-1', $admin));
        $this->assertSame(7, $this->balance($customerId));
        // Recording the payment again changes nothing (already paid), nor does a second award.
        $this->inTenant($this->tenant['organization'], fn () => app(OrderWorkflow::class)->awardPoints($this->orderModel($cod)));
        $this->assertSame(7, $this->balance($customerId));

        // Prepaid (bank transfer): paid first, earned at delivery — 450 → 4 points.
        $this->signIn('shopper@example.test');
        $prepaid = $this->customerOrder(['SHIRT' => 1], 'bank_transfer');
        $this->inTenant($this->tenant['organization'], fn () => app(OrderWorkflow::class)->confirmPayment($this->orderModel($prepaid), 'TRX-1', $admin));
        $this->assertSame(7, $this->balance($customerId));
        $this->advance($prepaid, 'delivered');
        $this->assertSame(11, $this->balance($customerId));
        $earned = $this->inTenant($this->tenant['organization'], fn () => LoyaltyTransaction::query()->where('customer_id', $customerId)->where('type', 'earn')->orderBy('created_at')->get());
        $this->assertSame([[$cod, 7], [$prepaid, 4]], $earned->map(fn (LoyaltyTransaction $t) => [$t->source_number, $t->points])->all());
        $this->assertSame((string) $this->orderModel($cod)->id, $earned[0]->order_id);

        // The shopper sees the balance on the account.
        $this->signIn('shopper@example.test');
        $this->browse('GET', $this->storeUrl('account/me'))->assertOk()
            ->assertJsonPath('data.loyalty.balance', 11)
            ->assertJsonPath('data.loyalty.point_value', '1.00')
            ->assertJsonPath('data.loyalty.tier', null);

        // One juice (138.00 of the 714.00 goods) is returned and refunded: 7 × 138/714 → 1 point back.
        $lines = collect($this->browse('GET', $this->storeUrl("account/orders/{$cod}"))->json('data.lines'))->pluck('id', 'sku')->all();
        $return = $this->browse('POST', $this->storeUrl("account/orders/{$cod}/returns"), [
            'reason_code' => 'damaged', 'lines' => [['order_line_id' => $lines['JUICE'], 'quantity' => 1]],
        ], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated()->json('data');
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
        $id = (string) $this->inTenant($this->tenant['organization'], fn () => OrderReturn::query()->where('number', $return['number'])->value('id'));
        $step = fn (string $action, array $body = []) => $this->postJson("/api/v1/web-order-returns/{$id}/{$action}", $body, ['Idempotency-Key' => (string) Str::uuid()])->assertOk();
        $step('approve');
        $step('receive', ['lines' => [['order_line_id' => $lines['JUICE'], 'restock' => true]]]);
        $this->assertSame(11, $this->balance($customerId));
        $step('refund', ['method' => 'bank_transfer', 'reference' => 'RF-1']);
        $this->assertSame(10, $this->balance($customerId));
        $this->getJson("/api/v1/loyalty/customers/{$customerId}")->assertOk()
            ->assertJsonPath('data.transactions.0.type', 'earn_reversal')
            ->assertJsonPath('data.transactions.0.points', -1)
            ->assertJsonPath('data.transactions.0.source_type', 'web_order_return')
            ->assertJsonPath('data.transactions.0.source_number', $return['number']);

        // With the program off the storefront shows nothing.
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
        $this->putJson('/api/v1/loyalty/settings', ['is_enabled' => false])->assertOk();
        $this->signIn('shopper@example.test');
        $this->browse('GET', $this->storeUrl('account/me'))->assertOk()->assertJsonPath('data.loyalty', null);
    }

    private function balance(string $customerId): int
    {
        return (int) $this->inTenant($this->tenant['organization'], fn () => LoyaltyAccount::query()->where('customer_id', $customerId)->value('balance') ?? 0);
    }
}
