<?php

namespace App\Modules\Inventory\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Sms\Infrastructure\Models\SmsMessage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC6 §1: web orders in the batch trace and recalls. Shop from BuildsCheckout: Pills 100
 * (batches EARLY 2, LATE 5), delivery inside Dhaka 60.
 */
class BatchRecallWebOrdersTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        config(['logging.channels.sms' => config('logging.channels.null')]);
        $this->buildShop();
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
    }

    private function enter(string $quantity, string $total, string $phone): TestResponse
    {
        return $this->postJson('/api/v1/web-orders', [
            'contact' => ['name' => 'Karim Uddin', 'phone' => $phone, 'email' => 'karim@example.test'],
            'lines' => [['variant_id' => $this->v['PILLS'], 'quantity' => $quantity]],
            'address' => ['recipient_name' => 'Karim Uddin', 'phone' => '01812345678', 'division_id' => self::DHAKA_DIVISION, 'district_id' => self::DHAKA, 'area' => 'Mirpur', 'address_line' => 'House 9, Road 4', 'postcode' => '1216'],
            'shipping_method_id' => $this->methods['inside'],
            'payment_method' => 'cod',
            'channel' => 'phone',
            'expected_total' => $total,
        ], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
    }

    private function recall(string $batchId, array $body): TestResponse
    {
        return $this->postJson("/api/v1/inventory/batches/{$batchId}/recall", $body + ['reason' => 'Maker recall'], ['Idempotency-Key' => (string) Str::uuid()]);
    }

    public function test_web_orders_are_traced_texted_and_kept_off_recalled_batches(): void
    {
        $early = (string) DB::table('batches')->where('batch_number', 'EARLY')->value('id');
        $order = $this->enter('3', '360.00', '+880 1812-345678')->json('data');

        $trace = $this->getJson("/api/v1/inventory/batches/{$early}/trace")->assertOk()->json('data');
        $this->assertSame(['2.000', 1], [$trace['totals']['sold'], $trace['web_orders']['count']]);
        $row = $trace['web_orders']['rows'][0];
        $this->assertSame([$order['number'], '2.000', 'Karim Uddin', '018••••678'], [$row['number'], $row['quantity'], $row['customer']['name'], $row['customer']['phone_masked']]);

        $this->patchJson('/api/v1/sms/settings', ['is_enabled' => true, 'driver' => 'log'])->assertOk();
        $late = (string) DB::table('batches')->where('batch_number', 'LATE')->value('id');
        $this->recall($late, ['block_sales' => true, 'notify_customers' => true])->assertOk()
            ->assertJsonPath('data.notices.recipients', 1)->assertJsonPath('data.notices.queued', 1);
        $this->assertSame(['01812345678'], SmsMessage::query()->withoutGlobalScopes()->where('purpose', 'batch_recall')->pluck('to_phone')->all());

        // LATE holds the only stock left (4) but is recalled: the web order cannot have it.
        $this->postJson('/api/v1/web-orders', [
            'contact' => ['name' => 'Karim Uddin', 'phone' => '01812345678'],
            'lines' => [['variant_id' => $this->v['PILLS'], 'quantity' => '1']],
            'address' => ['recipient_name' => 'Karim Uddin', 'phone' => '01812345678', 'division_id' => self::DHAKA_DIVISION, 'district_id' => self::DHAKA, 'area' => 'Mirpur', 'address_line' => 'House 9, Road 4', 'postcode' => '1216'],
            'shipping_method_id' => $this->methods['inside'],
            'payment_method' => 'cod',
            'channel' => 'phone',
            'expected_total' => '160.00',
        ], ['Idempotency-Key' => (string) Str::uuid()])->assertStatus(422)->assertJsonPath('error.code', 'INSUFFICIENT_STOCK');
        $this->assertSame('4.000', (string) DB::table('stock_levels')->where('batch_id', $late)->value('quantity'));
    }
}
