<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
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
 * WO3: internal staff notes on a web order.
 */
class WebOrderNotesTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
    }

    private function order(): string
    {
        $this->clearBrowser();
        $this->addToCart('SHIRT', 1);
        $total = $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'shipping_method_id' => $this->methods['inside'], 'payment_method' => 'cod'])->json('data.total');
        $number = $this->placeOrder($this->checkoutBody($total, ['payment_method' => 'cod']))->assertCreated()->json('data.order.number');
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);

        return Order::query()->withoutGlobalScopes()->where('number', $number)->value('id');
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function note(string $id, array $body): TestResponse
    {
        return $this->postJson("/api/v1/web-orders/{$id}/notes", $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    public function test_staff_add_notes_newest_first_with_the_author(): void
    {
        $id = $this->order();
        $this->assertSame([], $this->getJson("/api/v1/web-orders/{$id}")->assertOk()->json('data.staff_notes'));

        $this->note($id, ['body' => '  Called, no answer  '])->assertOk();
        $this->travel(1)->minutes();
        $notes = $this->note($id, ['body' => 'Wants it after 5pm'])->assertOk()->json('data.staff_notes');

        $this->assertSame(['Wants it after 5pm', 'Called, no answer'], array_column($notes, 'body'));
        $this->assertSame($this->tenant['admin']->id, $notes[0]['author']['id']);
        $this->assertSame($this->tenant['admin']->name, $notes[0]['author']['name']);
        $this->assertNotNull($notes[0]['at']);
        $audit = AuditLog::query()->withoutGlobalScopes()->where('subject_id', $id)->where('action', 'web_order.note_added')->get();
        $this->assertCount(2, $audit);

        // A note works on a cancelled order too, and goes with it when it is deleted for good.
        $this->postJson("/api/v1/web-orders/{$id}/cancel", ['reason' => 'Test order'], ['Idempotency-Key' => (string) Str::uuid()])->assertOk();
        $this->note($id, ['body' => 'Fake order'])->assertOk();
        $this->deleteJson("/api/v1/web-orders/{$id}/permanent")->assertNoContent();
        $this->assertSame(0, DB::table('order_notes')->where('order_id', $id)->count());
    }

    public function test_the_shopper_never_sees_staff_notes(): void
    {
        $id = $this->order();
        $this->note($id, ['body' => 'Rude on the phone'])->assertOk();
        $number = Order::query()->withoutGlobalScopes()->findOrFail($id)->number;
        $phone = Order::query()->withoutGlobalScopes()->findOrFail($id)->contact_phone;

        $this->clearBrowser();
        $track = $this->browse('GET', $this->storeUrl('orders/track?'.http_build_query(['number' => $number, 'phone' => $phone])))->assertOk();
        $this->assertStringNotContainsString('Rude on the phone', $track->getContent());
        $this->assertStringNotContainsString('staff_notes', $track->getContent());
    }

    public function test_validation_permissions_isolation_and_append_only(): void
    {
        $id = $this->order();
        $this->note($id, [])->assertStatus(422)->assertJsonPath('error.code', 'VALIDATION_FAILED');
        $this->note($id, ['body' => '   '])->assertStatus(422);
        $this->note($id, ['body' => str_repeat('a', 1001)])->assertStatus(422);
        $this->postJson("/api/v1/web-orders/{$id}/notes", ['body' => 'x'])->assertStatus(428);
        $this->note($id, ['body' => str_repeat('a', 1000)])->assertOk();

        $cashier = $this->createUserWithRole($this->tenant['organization'], SystemRole::Cashier, [$this->tenant['store']->branch_id]);
        $this->actingAsUser($cashier);
        $this->note($id, ['body' => 'x'])->assertForbidden();

        $this->openStore('Other Shop', 'other.example.test');
        $this->note($id, ['body' => 'x'])->assertNotFound();
        $this->assertSame(1, DB::table('order_notes')->where('order_id', $id)->count());

        $this->expectException(QueryException::class);
        DB::table('order_notes')->where('order_id', $id)->update(['body' => 'changed']);
    }
}
