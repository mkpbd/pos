<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Infrastructure\Models\CodRemittance;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * CR1: money still with couriers, one courier's unpaid COD orders, the statement check and
 * the list totals / search / sort.
 */
class CodRemittanceToolsTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    /** @var array<string, string> courier ids by name */
    private array $couriers = [];

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
        $this->staff();
        $this->couriers['Pathao'] = $this->postJson('/api/v1/shipping/couriers', ['name' => 'Pathao'])->assertCreated()->json('data.id');
        $this->couriers['Steadfast'] = $this->postJson('/api/v1/shipping/couriers', ['name' => 'Steadfast', 'sort_order' => 1])->assertCreated()->json('data.id');
    }

    /**
     * @param  array<string, string|int>  $items  sku => quantity
     */
    private function order(array $items, string $payment = 'cod'): string
    {
        $this->clearBrowser();
        foreach ($items as $sku => $quantity) {
            $this->addToCart($sku, $quantity);
        }
        $method = $this->methods['inside'];
        $total = $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'shipping_method_id' => $method, 'payment_method' => $payment])->json('data.total');
        $number = $this->placeOrder($this->checkoutBody($total, [
            'payment_method' => $payment,
            'shipping_method_id' => $method,
            'address' => $this->inlineAddress(),
        ]))->assertCreated()->json('data.order.number');
        $this->staff();

        return Order::query()->withoutGlobalScopes()->where('number', $number)->value('id');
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

    private function shipped(string $id, string $courier, string $tracking, bool $deliver = true): void
    {
        $this->act($id, 'process')->assertOk();
        $this->act($id, 'ship', ['courier_id' => $this->couriers[$courier], 'tracking_number' => $tracking])->assertOk();
        if ($deliver) {
            $this->act($id, 'shipment/events', ['status' => 'delivered'])->assertOk();
        }
    }

    private function orderOf(string $id): Order
    {
        return Order::query()->withoutGlobalScopes()->findOrFail($id);
    }

    /**
     * @return array<string, string> b, c (Pathao, delivered), far (Steadfast, delivered), transit (Pathao, on the way), paid (Pathao, paid), bank
     */
    private function orders(): array
    {
        $o = [];
        $o['b'] = $this->order(['RICE' => 1]);
        $this->shipped($o['b'], 'Pathao', 'PTH-100');
        $o['c'] = $this->order(['RICE' => 2]);
        $this->shipped($o['c'], 'Pathao', 'PTH-200');
        $o['far'] = $this->order(['RICE' => 1]);
        $this->shipped($o['far'], 'Steadfast', 'SF-1');
        $o['transit'] = $this->order(['RICE' => 1]);
        $this->shipped($o['transit'], 'Pathao', 'PTH-300', deliver: false);
        $o['paid'] = $this->order(['RICE' => 1]);
        $this->shipped($o['paid'], 'Pathao', 'PTH-400');
        $this->act($o['paid'], 'record-cod-payment', ['reference' => 'rider'])->assertOk();
        $o['bank'] = $this->order(['RICE' => 1], 'bank_transfer');

        return $o;
    }

    public function test_money_still_with_couriers_and_one_couriers_orders(): void
    {
        $o = $this->orders();
        $b = $this->orderOf($o['b']);
        $c = $this->orderOf($o['c']);

        $outstanding = $this->getJson('/api/v1/cod-remittances/outstanding')->assertOk()->json('data');
        $this->assertCount(2, $outstanding);
        $pathao = collect($outstanding)->firstWhere('courier.id', $this->couriers['Pathao']);
        $steadfast = collect($outstanding)->firstWhere('courier.id', $this->couriers['Steadfast']);
        $this->assertSame(['courier', 'order_count', 'amount', 'oldest_delivered_at'], array_keys($pathao));
        $this->assertSame('Pathao', $pathao['courier']['name']);
        $this->assertSame(2, $pathao['order_count']);
        $this->assertSame(bcadd((string) $b->total, (string) $c->total, 2), $pathao['amount']);
        $this->assertNotNull($pathao['oldest_delivered_at']);
        $this->assertSame(1, $steadfast['order_count']);
        // Largest amount first.
        $this->assertSame($this->couriers['Pathao'], $outstanding[0]['courier']['id']);

        $this->getJson('/api/v1/cod-remittances/candidates')->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['courier_id']]]);
        $list = $this->getJson('/api/v1/cod-remittances/candidates?courier_id='.$this->couriers['Pathao'])->assertOk();
        $this->assertSame([$o['b'], $o['c']], array_column($list->json('data'), 'id'));
        $this->assertSame(2, $list->json('meta.total'));
        $this->assertFalse($list->json('meta.truncated'));
        $first = $list->json('data.0');
        $this->assertSame(['id', 'number', 'placed_at', 'delivered_at', 'contact_name', 'contact_phone', 'tracking_number', 'total', 'paid_total', 'amount', 'currency'], array_keys($first));
        $this->assertSame(['PTH-100', (string) $b->total, (string) $b->total], [$first['tracking_number'], $first['amount'], $first['total']]);

        // Recording a remittance takes the orders off both answers.
        $this->postJson('/api/v1/cod-remittances', [
            'courier_id' => $this->couriers['Pathao'], 'received_at' => now('Asia/Dhaka')->toDateString(), 'method' => 'cash', 'fee_amount' => '0', 'order_ids' => [$o['b'], $o['c']],
        ], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
        $this->assertSame([$this->couriers['Steadfast']], array_column(array_column($this->getJson('/api/v1/cod-remittances/outstanding')->json('data'), 'courier'), 'id'));
        $this->getJson('/api/v1/cod-remittances/candidates?courier_id='.$this->couriers['Pathao'])->assertJsonCount(0, 'data');
    }

    public function test_the_statement_check_follows_the_remittance_rules(): void
    {
        $o = $this->orders();
        $number = fn (string $key) => $this->orderOf($o[$key])->number;

        $values = [mb_strtolower($number('b')), ' PTH-200 ', $number('far'), 'pth-300', $number('paid'), $number('bank'), 'NOPE-1', '', $number('b')];
        $this->postJson('/api/v1/cod-remittances/lookup', ['courier_id' => $this->couriers['Pathao']])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['values']]]);
        $answer = $this->postJson('/api/v1/cod-remittances/lookup', ['courier_id' => $this->couriers['Pathao'], 'values' => $values])->assertOk()->json('data');

        $this->assertSame(
            [
                [mb_strtolower($number('b')), $o['b'], 'ok'],
                ['PTH-200', $o['c'], 'ok'],
                [$number('far'), $o['far'], 'other_courier'],
                ['pth-300', $o['transit'], 'not_delivered'],
                [$number('paid'), $o['paid'], 'already_paid'],
                [$number('bank'), $o['bank'], 'not_cod'],
                ['NOPE-1', null, 'not_found'],
                // The blank value is dropped; the same order named twice is listed twice.
                [$number('b'), $o['b'], 'ok'],
            ],
            array_map(fn (array $r) => [$r['value'], $r['order_id'], $r['reason']], $answer),
        );
        $this->assertSame((string) $this->orderOf($o['c'])->total, $answer[1]['amount']);
        $this->assertNull($answer[6]['amount']);
    }

    public function test_list_totals_search_and_sort(): void
    {
        $o = $this->orders();
        $post = fn (array $ids, string $reference, string $fee) => $this->postJson('/api/v1/cod-remittances', [
            'courier_id' => $this->couriers[$ids === [$o['far']] ? 'Steadfast' : 'Pathao'], 'reference' => $reference, 'received_at' => now('Asia/Dhaka')->toDateString(),
            'method' => 'bank_transfer', 'fee_amount' => $fee, 'order_ids' => $ids,
        ], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated()->json('data');
        $one = $post([$o['b'], $o['c']], 'PTH-STMT-7', '20.00');
        $two = $post([$o['far']], 'SF-WEEK-2', '5.50');

        $list = $this->getJson('/api/v1/cod-remittances')->assertOk();
        $this->assertSame([
            'count' => 2,
            'gross_amount' => bcadd($one['gross_amount'], $two['gross_amount'], 2),
            'fee_amount' => '25.50',
            'net_amount' => bcadd($one['net_amount'], $two['net_amount'], 2),
        ], $list->json('meta.totals'));
        // Totals cover every page.
        $this->getJson('/api/v1/cod-remittances?per_page=1')->assertJsonCount(1, 'data')->assertJsonPath('meta.totals.count', 2);
        $this->assertSame(['SF-WEEK-2'], array_column($this->getJson('/api/v1/cod-remittances?search=sf-week')->assertJsonPath('meta.totals.fee_amount', '5.50')->json('data'), 'reference'));
        $this->assertSame([$two['number'], $one['number']], array_column($this->getJson('/api/v1/cod-remittances?sort=gross_amount')->json('data'), 'number'));
        $this->getJson('/api/v1/cod-remittances?search=nothing')->assertJsonPath('meta.totals', ['count' => 0, 'gross_amount' => '0.00', 'fee_amount' => '0.00', 'net_amount' => '0.00']);

        // The remittance's orders carry their tracking numbers.
        $detail = $this->getJson("/api/v1/cod-remittances/{$one['id']}")->assertOk()->json('data.lines');
        $this->assertSame(['PTH-100', 'PTH-200'], array_column($detail, 'tracking_number'));
        $this->assertArrayHasKey('contact_phone', $detail[0]);
    }

    public function test_permissions_branches_and_other_organizations(): void
    {
        $o = $this->orders();
        $org = $this->tenant['organization'];
        $number = $this->orderOf($o['b'])->number;
        $lookup = fn () => $this->postJson('/api/v1/cod-remittances/lookup', ['courier_id' => $this->couriers['Pathao'], 'values' => [$number]]);

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$this->tenant['branch']->id]));
        $this->getJson('/api/v1/cod-remittances/outstanding')->assertForbidden();
        $this->getJson('/api/v1/cod-remittances/candidates?courier_id='.$this->couriers['Pathao'])->assertForbidden();
        $lookup()->assertForbidden();

        // Another branch's accountant sees none of this branch's orders.
        $other = $this->createBranch($org, 'B2')->id;
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$other]));
        $this->getJson('/api/v1/cod-remittances/outstanding')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/cod-remittances/candidates?courier_id='.$this->couriers['Pathao'])->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('meta.total', 0);
        $lookup()->assertOk()->assertJsonPath('data.0.reason', 'not_found')->assertJsonPath('data.0.order_id', null);

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$this->tenant['branch']->id]));
        $this->getJson('/api/v1/cod-remittances/outstanding')->assertOk()->assertJsonCount(2, 'data');
        $lookup()->assertOk()->assertJsonPath('data.0.reason', 'ok');

        // Another organization: nothing, and our tracking numbers name no order there.
        $this->openStore('Other Shop', 'other.example.test');
        $mine = $this->postJson('/api/v1/shipping/couriers', ['name' => 'Pathao'])->json('data.id');
        $this->getJson('/api/v1/cod-remittances/outstanding')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/v1/cod-remittances/candidates?courier_id={$mine}")->assertOk()->assertJsonCount(0, 'data');
        $this->postJson('/api/v1/cod-remittances/lookup', ['courier_id' => $mine, 'values' => [$number, 'PTH-100']])->assertOk()
            ->assertJsonPath('data.0.reason', 'not_found')->assertJsonPath('data.1.reason', 'not_found');
        $this->assertSame(0, CodRemittance::query()->withoutGlobalScopes()->count());
    }
}
