<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC7: one pick list for many web orders — aggregated by variant and batch, in the store's
 * walking order (unassigned last), with the per-order quantities and an orders section.
 */
class OrderPickListTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, ReadsExports, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
    }

    /**
     * @param  array<string, int>  $items  sku => quantity
     */
    private function order(array $items, string $payment = 'cod'): string
    {
        $this->clearBrowser();
        foreach ($items as $sku => $quantity) {
            $this->addToCart($sku, $quantity);
        }
        $total = $this->previewCheckout(['address' => ['district_id' => self::DHAKA], 'shipping_method_id' => $this->methods['inside'], 'payment_method' => $payment])->json('data.total');
        $number = $this->placeOrder($this->checkoutBody($total, ['payment_method' => $payment]))->assertCreated()->json('data.order.number');

        return Order::query()->withoutGlobalScopes()->where('number', $number)->value('id');
    }

    private function staff(): void
    {
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
    }

    private function number(string $id): string
    {
        return Order::query()->withoutGlobalScopes()->whereKey($id)->value('number');
    }

    private function orderStatus(string $id): string
    {
        return Order::query()->withoutGlobalScopes()->findOrFail($id)->status->value;
    }

    private function location(string $code, int $sortOrder, bool $active = true): string
    {
        $id = (string) Str::uuid();
        DB::table('storage_locations')->insert([
            'id' => $id, 'organization_id' => $this->tenant['organization']->id, 'store_id' => $this->tenant['store']->id,
            'code' => $code, 'sort_order' => $sortOrder, 'is_active' => $active, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function home(string $sku, string $locationId, bool $primary = true, int $sort = 0): void
    {
        DB::table('variant_locations')->insert([
            'id' => (string) Str::uuid(), 'organization_id' => $this->tenant['organization']->id, 'store_id' => $this->tenant['store']->id,
            'variant_id' => $this->v[$sku], 'location_id' => $locationId, 'is_primary' => $primary, 'sort' => $sort,
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    /**
     * Shirt at B-02 (also A-01), Juice at A-01, Pills at C-01, Rice nowhere.
     */
    private function locations(): void
    {
        $a = $this->location('A-01', 10);
        $b = $this->location('B-02', 20);
        $c = $this->location('C-01', 30);
        $closed = $this->location('Z-99', 1, active: false);
        $this->home('SHIRT', $b);
        $this->home('SHIRT', $a, primary: false);
        $this->home('JUICE', $a);
        $this->home('PILLS', $c);
        // An inactive location does not count: Rice stays unassigned.
        $this->home('RICE', $closed);
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function pickList(array $body, string $query = ''): TestResponse
    {
        return $this->postJson('/api/v1/orders/pick-list'.$query, $body);
    }

    public function test_lines_are_aggregated_across_orders_in_walking_order_with_unassigned_last(): void
    {
        // Pills FEFO: the first order takes the 2 EARLY and 1 LATE, the second 1 LATE.
        $first = $this->order(['SHIRT' => 1, 'PILLS' => 3, 'RICE' => 2]);
        $second = $this->order(['SHIRT' => 2, 'PILLS' => 1]);
        $third = $this->order(['JUICE' => 1]);
        $this->locations();
        $this->staff();
        [$n1, $n2, $n3] = [$this->number($first), $this->number($second), $this->number($third)];

        $data = $this->pickList(['order_ids' => [$first, $second, $third]])->assertOk()->json('data');

        $this->assertSame([
            ['A-01', 'Juice', null, '1', [[$n3, '1']]],
            ['B-02', 'Shirt', null, '3', [[$n1, '1'], [$n2, '2']]],
            ['C-01', 'Pills', 'EARLY', '2', [[$n1, '2']]],
            ['C-01', 'Pills', 'LATE', '2', [[$n1, '1'], [$n2, '1']]],
            ['No location', 'Rice', null, '2', [[$n1, '2']]],
        ], array_map(fn (array $l) => [
            $l['location_label'], $l['product_name'], $l['batch']['batch_number'] ?? null, $l['quantity'],
            array_map(fn (array $o) => [$o['number'], $o['quantity']], $l['orders']),
        ], $data['lines']));
        $this->assertSame(['A-01'], $data['lines'][1]['overflow_locations']);
        $this->assertNull($data['lines'][4]['location']);
        $this->assertSame(['SHIRT', $this->v['SHIRT']], [$data['lines'][1]['sku'], $data['lines'][1]['variant_id']]);
        $this->assertSame([$this->tenant['store']->id, 3, []], [$data['store']['id'], $data['order_count'], $data['marked_processing']]);
        $this->assertSame([
            [$n1, 'confirmed', '6', 3],
            [$n2, 'confirmed', '3', 2],
            [$n3, 'confirmed', '1', 1],
        ], array_map(fn (array $o) => [$o['number'], $o['status'], $o['item_count'], $o['line_count']], $data['orders']));
        $this->assertNotEmpty($data['orders'][0]['customer_name']);

        // Not stored, but audited with the order numbers; the orders do not move.
        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'orders.pick_list_printed')->sole();
        $this->assertSame([$n1, $n2, $n3], $audit->new_values['numbers']);
        $this->assertSame(['confirmed', 'confirmed', 'confirmed'], [$this->orderStatus($first), $this->orderStatus($second), $this->orderStatus($third)]);
    }

    public function test_only_confirmed_or_processing_orders_of_one_store(): void
    {
        $confirmed = $this->order(['SHIRT' => 1]);
        $pending = $this->order(['RICE' => 1], 'bank_transfer');
        $other = $this->order(['JUICE' => 1]);
        $this->staff();
        $north = $this->createBranch($this->tenant['organization'], 'NORTH')->stores()->firstOrFail()->id;
        DB::table('orders')->where('id', $other)->update(['store_id' => $north]);

        $this->pickList(['order_ids' => [$confirmed, $pending]])->assertStatus(422)
            ->assertJsonPath('error.code', 'PICK_LIST_INVALID_STATUS')
            ->assertJsonPath('error.details.numbers', [$this->number($pending)]);
        $this->pickList(['order_ids' => [$confirmed, $other]])->assertStatus(422)
            ->assertJsonPath('error.code', 'PICK_LIST_MIXED_STORES')
            ->assertJsonPath('error.details.numbers', [$this->number($other)]);
        // An explicit store: the orders of any other store are the offending ones.
        $this->pickList(['order_ids' => [$confirmed, $other], 'store_id' => $north])->assertStatus(422)
            ->assertJsonPath('error.details.numbers', [$this->number($confirmed)]);
        $this->pickList(['order_ids' => [$other], 'store_id' => $north])->assertOk()
            ->assertJsonPath('data.store.id', $north)->assertJsonPath('data.lines.0.location_label', 'No location');

        // Processing orders can be picked (again).
        $this->postJson("/api/v1/web-orders/{$confirmed}/process", [], ['Idempotency-Key' => (string) Str::uuid()])->assertOk();
        $this->pickList(['order_ids' => [$confirmed]])->assertOk()->assertJsonPath('data.orders.0.status', 'processing');

        $this->pickList(['order_ids' => []])->assertStatus(422);
        $this->pickList(['order_ids' => array_fill(0, 101, (string) Str::uuid())])->assertStatus(422);
        $this->pickList(['order_ids' => [$confirmed, (string) Str::uuid()]])->assertNotFound();
        $this->assertSame(2, AuditLog::query()->withoutGlobalScopes()->where('action', 'orders.pick_list_printed')->count());
    }

    public function test_mark_processing_moves_confirmed_orders_through_the_workflow(): void
    {
        $confirmed = $this->order(['SHIRT' => 1]);
        $processing = $this->order(['JUICE' => 2]);
        $this->staff();
        $this->postJson("/api/v1/web-orders/{$processing}/process", [], ['Idempotency-Key' => (string) Str::uuid()])->assertOk();

        // web_orders.view prints; marking needs web_orders.manage too.
        $accountant = $this->createUserWithRole($this->tenant['organization'], SystemRole::Accountant, [$this->tenant['store']->branch_id]);
        $this->actingAsUser($accountant);
        $this->pickList(['order_ids' => [$confirmed, $processing]])->assertOk();
        $this->pickList(['order_ids' => [$confirmed, $processing], 'mark_processing' => true])->assertForbidden();
        $this->assertSame('confirmed', $this->orderStatus($confirmed));

        $this->staff();
        $data = $this->pickList(['order_ids' => [$confirmed, $processing], 'mark_processing' => true])->assertOk()->json('data');
        $this->assertSame([$this->number($confirmed)], $data['marked_processing']);
        $this->assertSame(['processing', 'processing'], array_column($data['orders'], 'status'));
        $this->assertSame('processing', $this->orderStatus($confirmed));

        // Through the status transition: history and the usual audit.
        $this->assertSame(1, DB::table('order_status_history')->where('order_id', $confirmed)->where('from_status', 'confirmed')->where('to_status', 'processing')->count());
        $this->assertSame(1, AuditLog::query()->withoutGlobalScopes()->where('action', 'web_order.processing')->where('subject_id', $confirmed)->count());
        $printed = AuditLog::query()->withoutGlobalScopes()->where('action', 'orders.pick_list_printed')->orderByDesc('created_at')->orderByDesc('id')->first();
        $this->assertSame([$this->number($confirmed)], $printed->new_values['marked_processing']);
    }

    public function test_pdf_renders_lines_breakdown_and_orders(): void
    {
        $pdf = $this->fakePdfRenderer();
        $first = $this->order(['SHIRT' => 1, 'PILLS' => 3, 'RICE' => 2]);
        $second = $this->order(['SHIRT' => 2]);
        $this->locations();
        $this->staff();

        $this->pickList(['order_ids' => [$first, $second]], '?format=pdf')->assertOk()
            ->assertHeader('Content-Type', 'application/pdf');
        $html = $pdf->lastHtml();
        foreach (['Pick list', 'Main Store', '2 orders', 'A-01', 'B-02', 'C-01', 'No location', 'Also: A-01', 'Shirt', 'EARLY', 'LATE', $this->number($first).' × 1', $this->number($second).' × 2', 'Orders', 'Picked by'] as $text) {
            $this->assertStringContainsString(e($text), $html);
        }
        $this->assertLessThan(strpos($html, 'No location'), strpos($html, 'B-02'), 'unassigned lines last');
    }

    public function test_permissions_and_tenant_isolation(): void
    {
        $id = $this->order(['SHIRT' => 1]);
        $this->staff();
        $cashier = $this->createUserWithRole($this->tenant['organization'], SystemRole::Cashier, [$this->tenant['store']->branch_id]);
        $this->actingAsUser($cashier);
        $this->pickList(['order_ids' => [$id]])->assertForbidden();

        $this->openStore('Other Shop', 'other.example.test');
        $this->pickList(['order_ids' => [$id]])->assertNotFound();
        $this->assertSame(0, AuditLog::query()->withoutGlobalScopes()->where('action', 'orders.pick_list_printed')->count());
    }
}
