<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Orders\Tests\Concerns\BuildsCustomerOrders;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * WS-01: staff web-order screens follow the user's branches (an order belongs to the branch
 * it is fulfilled from). Another branch's order, return or remittance answers like an unknown one.
 */
class WebOrderBranchScopeTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsCustomerOrders, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private Order $order;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildShop();
        $this->addToCart('SHIRT', 1);
        $total = $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'shipping_method_id' => $this->methods['inside'], 'payment_method' => 'cod'])->json('data.total');
        $number = $this->placeOrder($this->checkoutBody($total, ['payment_method' => 'cod']))->assertCreated()->json('data.order.number');
        $this->advance($number, 'delivered');
        $this->order = $this->orderModel($number);
        $this->assertSame($this->tenant['branch']->id, $this->order->branch_id);
    }

    public function test_a_user_of_another_branch_cannot_see_or_work_on_the_order(): void
    {
        $org = $this->tenant['organization'];
        $other = $this->createBranch($org, 'B2')->id;
        $main = $this->tenant['branch']->id;
        $id = $this->order->id;
        $courierId = $this->order->shipment()->value('courier_id');
        $remit = ['courier_id' => $courierId, 'received_at' => now('Asia/Dhaka')->toDateString(), 'method' => 'cash', 'fee_amount' => '0', 'order_ids' => [$id]];

        // COD remittance: the other branch's accountant cannot settle it; this branch's can.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$other]));
        $refused = $this->send('/api/v1/cod-remittances', $remit)->assertUnprocessable()->assertJsonPath('error.code', 'REMITTANCE_INVALID');
        $this->assertSame('not_found', $refused->json('error.details.orders.0.reason'));
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$main]));
        $remittance = $this->send('/api/v1/cod-remittances', $remit)->assertCreated()->json('data.id');
        $this->assertSame(1, $this->getJson('/api/v1/cod-remittances')->assertOk()->json('meta.pagination.total'));
        $this->getJson("/api/v1/cod-remittances/{$remittance}")->assertOk();

        $this->actingAsUser($this->tenant['admin']);
        $line = $this->order->lines()->value('id');
        $return = $this->send("/api/v1/web-orders/{$id}/returns", ['reason_code' => 'changed_mind', 'lines' => [['order_line_id' => $line, 'quantity' => 1]]])->assertCreated()->json('data.id');

        // The other branch: lists are empty, single records 404, bulk rows NOT_FOUND.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$other]));
        $this->assertSame(0, $this->getJson('/api/v1/cod-remittances')->assertOk()->json('meta.pagination.total'));
        $this->getJson("/api/v1/cod-remittances/{$remittance}")->assertNotFound();

        $far = $this->createUserWithRole($org, SystemRole::OnlineStoreManager, [$other]);
        $this->actingAsUser($far);
        $list = $this->getJson('/api/v1/web-orders')->assertOk();
        $this->assertSame([0, 0], [$list->json('meta.pagination.total'), $list->json('meta.status_counts.all')]);
        $this->getJson("/api/v1/web-orders/{$id}")->assertNotFound();
        $this->getJson("/api/v1/web-orders/print?kind=invoice&ids[]={$id}")->assertNotFound();
        $this->send("/api/v1/web-orders/{$id}/process")->assertNotFound();
        $this->send("/api/v1/web-orders/{$id}/cancel", ['reason' => 'x'])->assertNotFound();
        $this->send("/api/v1/web-orders/{$id}/notes", ['body' => 'x'])->assertNotFound();
        $this->send('/api/v1/orders/pick-list', ['order_ids' => [$id]])->assertNotFound();
        $this->send('/api/v1/web-orders/quote', ['order_id' => $id, 'lines' => [['variant_id' => $this->v['SHIRT'], 'quantity' => 1]]])->assertNotFound();
        $this->assertSame('NOT_FOUND', $this->send('/api/v1/web-orders/bulk/process', ['order_ids' => [$id]])->assertOk()->json('data.results.0.error_code'));
        $this->assertSame('NOT_FOUND', $this->send('/api/v1/web-orders/bulk/confirm', ['ids' => [$id]])->assertOk()->json('data.results.0.error_code'));
        $this->assertSame(0, $this->getJson('/api/v1/web-order-returns')->assertOk()->json('meta.pagination.total'));
        $this->getJson("/api/v1/web-order-returns/{$return}")->assertNotFound();
        $this->send("/api/v1/web-order-returns/{$return}/approve")->assertNotFound();
        // WR1: notes and the bulk steps follow the same branches.
        $this->send("/api/v1/web-order-returns/{$return}/notes", ['body' => 'x'])->assertNotFound();
        $this->assertSame('NOT_FOUND', $this->send('/api/v1/web-order-returns/bulk/approve', ['return_ids' => [$return]])->assertOk()->json('data.results.0.error_code'));
        $this->assertSame('NOT_FOUND', $this->send('/api/v1/web-order-returns/bulk/receive', ['return_ids' => [$return]])->assertOk()->json('data.results.0.error_code'));
        // A staff order would belong to the fulfilment store's branch.
        $this->send('/api/v1/web-orders', [])->assertForbidden();

        // This branch's manager sees and works on all of it.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::OnlineStoreManager, [$main]));
        $this->assertSame(1, $this->getJson('/api/v1/web-orders')->assertOk()->json('meta.pagination.total'));
        $this->getJson("/api/v1/web-orders/{$id}")->assertOk();
        $this->getJson("/api/v1/web-orders/print?kind=invoice&ids[]={$id}")->assertOk();
        $this->send('/api/v1/orders/pick-list', ['order_ids' => [$id]])->assertUnprocessable()->assertJsonPath('error.code', 'PICK_LIST_INVALID_STATUS');
        $this->assertSame('INVALID_STATUS_TRANSITION', $this->send('/api/v1/web-orders/bulk/process', ['order_ids' => [$id]])->assertOk()->json('data.results.0.error_code'));
        $this->assertSame(1, $this->getJson('/api/v1/web-order-returns')->assertOk()->json('meta.pagination.total'));
        $this->getJson("/api/v1/web-order-returns/{$return}")->assertOk();
        $this->send('/api/v1/web-orders', [])->assertUnprocessable();
    }

    public function test_users_with_every_branch_see_every_order(): void
    {
        $org = $this->tenant['organization'];
        $other = $this->createBranch($org, 'B2')->id;
        $user = $this->createUserWithRole($org, SystemRole::OnlineStoreManager, [$other]);
        $this->actingAsUser($this->tenant['admin']);
        $this->patchJson("/api/v1/users/{$user->id}", ['permission_overrides' => [['permission' => 'branches.access_all', 'effect' => 'grant']]])->assertOk();

        foreach ([$this->tenant['admin'], User::query()->withoutGlobalScopes()->findOrFail($user->id)] as $who) {
            $this->actingAsUser($who);
            $this->assertSame(1, $this->getJson('/api/v1/web-orders')->assertOk()->json('meta.pagination.total'));
            $this->getJson("/api/v1/web-orders/{$this->order->id}")->assertOk();
        }
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function send(string $uri, array $body = []): TestResponse
    {
        return $this->postJson($uri, $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }
}
