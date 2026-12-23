<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Application\Actions\OrderWorkflow;
use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Orders\Tests\Concerns\BuildsCustomerOrders;
use App\Modules\Payments\Tests\Concerns\InteractsWithRegisters;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\Role;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * WR1: web returns list filters, sort and waiting time; approve / receive in bulk; staff notes;
 * the customer's other returns and what other returns hold of each line.
 */
class WebReturnToolsTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsCustomerOrders, BuildsOnlineCatalog, InteractsWithRegisters, InteractsWithTenancy, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
    }

    /** @param  array<string, int>  $items */
    private function deliveredOrder(array $items): string
    {
        $number = $this->customerOrder($items);
        $this->advance($number, 'delivered');
        $admin = (string) $this->tenant['admin']->id;
        $this->inTenant($this->tenant['organization'], fn () => app(OrderWorkflow::class)->recordCodPayment($this->orderModel($number), 'COD-1', $admin));

        return $number;
    }

    /** Requests a return of `$quantity` juice on the order (as its shopper) and returns its id. */
    private function requestJuice(string $number, int $quantity, string $reason = 'damaged'): string
    {
        $lines = collect($this->browse('GET', $this->storeUrl("account/orders/{$number}"))->json('data.lines'))->pluck('id', 'sku')->all();
        $created = $this->browse('POST', $this->storeUrl("account/orders/{$number}/returns"), ['reason_code' => $reason, 'lines' => [['order_line_id' => $lines['JUICE'], 'quantity' => $quantity]]], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertCreated()->json('data');

        return (string) $this->inTenant($this->tenant['organization'], fn () => OrderReturn::query()->where('number', $created['number'])->value('id'));
    }

    private function staff(): void
    {
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
    }

    /** @param  array<string, mixed>  $body */
    private function send(string $uri, array $body = []): TestResponse
    {
        return $this->postJson("/api/v1/web-order-returns/{$uri}", $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    public function test_list_filters_sort_and_waiting_time(): void
    {
        $this->registerShopper(self::HOST);
        $number = $this->deliveredOrder(['JUICE' => 3]);
        $first = $this->requestJuice($number, 1, 'damaged');
        $this->travel(2)->days();
        $second = $this->requestJuice($number, 2, 'changed_mind');
        $this->staff();

        $rows = $this->getJson('/api/v1/web-order-returns')->assertOk()->json('data');
        $this->assertSame([$second, $first], array_column($rows, 'id'));
        $this->assertSame(1, $rows[0]['line_count']);
        $this->assertNotNull($rows[0]['contact_phone']);
        $this->assertNotNull($rows[0]['waiting_since']);

        $this->assertSame([$first], array_column($this->getJson('/api/v1/web-order-returns?reason_code=damaged')->json('data'), 'id'));
        $this->assertSame([], $this->getJson('/api/v1/web-order-returns?requested_by=staff')->json('data'));
        $this->assertCount(2, $this->getJson('/api/v1/web-order-returns?requested_by=customer')->json('data'));
        $this->assertSame([$first, $second], array_column($this->getJson('/api/v1/web-order-returns?sort=created_at')->json('data'), 'id'));
        $this->assertSame([$second, $first], array_column($this->getJson('/api/v1/web-order-returns?sort=-refund_amount')->json('data'), 'id'));

        // The older one approved now waits since now: the newer request has waited longer.
        $this->send("{$first}/approve")->assertOk();
        $this->assertSame([$second, $first], array_column($this->getJson('/api/v1/web-order-returns?sort=waiting')->json('data'), 'id'));

        // Dates are calendar days of the request; the counts follow the filters.
        $today = now()->setTimezone('Asia/Dhaka')->format('Y-m-d');
        $page = $this->getJson("/api/v1/web-order-returns?date_from={$today}&date_to={$today}")->assertOk();
        $this->assertSame([$second], array_column($page->json('data'), 'id'));
        $page->assertJsonPath('meta.status_counts.all', 1);
        $this->getJson('/api/v1/web-order-returns?sort=drop')->assertStatus(422);
        $this->getJson('/api/v1/web-order-returns?reason_code=nope')->assertStatus(422);
    }

    public function test_bulk_approve_and_receive_run_return_by_return(): void
    {
        $this->registerShopper(self::HOST);
        $number = $this->deliveredOrder(['JUICE' => 3]);
        $a = $this->requestJuice($number, 1);
        $b = $this->requestJuice($number, 1);
        $this->staff();
        $this->send("{$b}/reject", ['reason' => 'Opened'])->assertOk();

        $answer = $this->send('bulk/approve', ['return_ids' => [$a, $b, (string) Str::uuid()], 'note' => 'OK to send'])->assertOk()->json('data');
        $this->assertSame([1, 2], [$answer['succeeded'], $answer['failed']]);
        $this->assertSame([true, false, false], array_column($answer['results'], 'ok'));
        $this->assertSame('INVALID_STATUS_TRANSITION', $answer['results'][1]['error_code']);
        $this->assertSame('NOT_FOUND', $answer['results'][2]['error_code']);
        $this->getJson("/api/v1/web-order-returns/{$a}")->assertJsonPath('data.status', 'approved')->assertJsonPath('data.staff_note', 'OK to send');

        $received = $this->send('bulk/receive', ['return_ids' => [$a]])->assertOk()->json('data');
        $this->assertSame(1, $received['succeeded']);
        $detail = $this->getJson("/api/v1/web-order-returns/{$a}")->assertJsonPath('data.status', 'received')->json('data');
        $this->assertTrue($detail['lines'][0]['restock']);

        $this->send('bulk/approve', ['return_ids' => []])->assertStatus(422);
        $this->postJson('/api/v1/web-order-returns/bulk/receive', ['return_ids' => [$a]])->assertStatus(428);

        // Viewers cannot; another organization sees none of them.
        $viewer = $this->createUserWithRole($this->tenant['organization'], SystemRole::Cashier, [$this->tenant['store']->branch_id]);
        $this->actingAsUser($viewer);
        $this->send('bulk/approve', ['return_ids' => [$a]])->assertForbidden();
        $this->openStore('Other Shop', 'other.example.test');
        $this->assertSame('NOT_FOUND', $this->send('bulk/receive', ['return_ids' => [$a]])->json('data.results.0.error_code'));
    }

    public function test_staff_notes_other_returns_and_what_other_returns_hold(): void
    {
        $this->registerShopper(self::HOST);
        $number = $this->deliveredOrder(['JUICE' => 3]);
        $first = $this->requestJuice($number, 1);
        $second = $this->requestJuice($number, 2);
        $this->staff();

        $detail = $this->getJson("/api/v1/web-order-returns/{$second}")->assertOk()->json('data');
        $this->assertSame('1', $detail['lines'][0]['returned_elsewhere']);
        $this->assertSame(1, $detail['other_returns']['count']);
        $this->assertSame($first, $detail['other_returns']['returns'][0]['id']);
        $this->assertNotNull($detail['shipping_address']['address_line']);
        $this->assertSame([], $detail['staff_notes']);

        $notes = $this->send("{$second}/notes", ['body' => '  Box was open  '])->assertOk()->json('data.staff_notes');
        $this->assertSame('Box was open', $notes[0]['body']);
        $this->assertSame($this->tenant['admin']->id, $notes[0]['author']['id']);
        $this->assertSame(1, AuditLog::query()->withoutGlobalScopes()->where('subject_id', $second)->where('action', 'web_return.note_added')->count());
        $this->send("{$second}/notes", ['body' => '   '])->assertStatus(422);
        $this->send("{$second}/notes", ['body' => str_repeat('a', 1001)])->assertStatus(422);
        $this->postJson("/api/v1/web-order-returns/{$second}/notes", ['body' => 'x'])->assertStatus(428);

        // A rejected return holds nothing any more.
        $this->send("{$first}/reject", ['reason' => 'No'])->assertOk();
        $this->assertSame('0', $this->getJson("/api/v1/web-order-returns/{$second}")->json('data.lines.0.returned_elsewhere'));

        // The shopper never sees staff notes.
        $this->clearBrowser();
        $this->signIn('shopper@example.test');
        $returns = $this->browse('GET', $this->storeUrl('account/returns'))->assertOk()->getContent();
        $this->assertStringNotContainsString('Box was open', (string) $returns);

        // Only staff who refund or manage orders write notes; other organizations see nothing.
        $this->staff();
        $viewer = $this->createUserWithRole($this->tenant['organization'], SystemRole::Accountant, [$this->tenant['store']->branch_id]);
        $viewerRole = $this->postJson('/api/v1/roles', ['name' => 'Viewer', 'permissions' => ['web_orders.view']])->assertCreated()->json('data.id');
        $this->actingAsUser($this->createUserWithRole($this->tenant['organization'], Role::query()->withoutGlobalScopes()->findOrFail($viewerRole), [$this->tenant['store']->branch_id]));
        $this->send("{$second}/notes", ['body' => 'x'])->assertForbidden();
        $this->actingAsUser($viewer);
        $this->send("{$second}/notes", ['body' => 'Accountant note'])->assertOk();
        $this->openStore('Other Shop', 'other.example.test');
        $this->send("{$second}/notes", ['body' => 'x'])->assertNotFound();

        $this->expectException(QueryException::class);
        DB::table('order_return_notes')->where('order_return_id', $second)->update(['body' => 'changed']);
    }
}
