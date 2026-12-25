<?php

namespace App\Modules\Customers\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * CU1b: the customer page — the customer with figures (archived too), one timeline from the
 * modules that own each event (only what the viewer may see, a page at a time) and staff notes.
 */
class CustomerPageTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    private Organization $org;

    private User $admin;

    private string $branchId;

    private string $storeId;

    private Customer $rahim;

    private Customer $karim;

    protected function setUp(): void
    {
        parent::setUp();
        ['admin' => $this->admin, 'organization' => $this->org, 'branch' => $branch] = $this->provisionTenant('Alpha');
        $this->branchId = $branch->id;
        $this->actingAsUser($this->admin);
        $this->storeId = $this->mainStoreId($this->org);

        // Rahim: 250 opening balance, bought 30.00 in the shop with 10 paid, then paid 5.
        $this->rahim = $this->customer($this->org, 'Rahim Uddin', '1000', null, '250');
        $juice = $this->sellable($this->org, 'Mango Juice', '15.00');
        $this->stockUp($this->storeId, $juice, '10');
        $this->checkout($this->cart($this->storeId, [[$juice, '2']], [['cash', '10']], ['customer_id' => $this->rahim->id]))->assertCreated();
        $this->postJson('/api/v1/customer-payments', ['customer_id' => $this->rahim->id, 'branch_id' => $this->branchId, 'amount' => '5', 'method' => 'cash', 'reference' => 'Slip 7'], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();

        // Karim: joined 100 days ago, web orders 10 and 2 days ago, a text message yesterday.
        $this->karim = $this->customer($this->org, 'Karim Ahmed');
        $this->inTenant($this->org, fn () => $this->karim->forceFill(['created_at' => now()->subDays(100), 'phone' => '01812345678'])->save());
        $this->webOrder('WEB-000001', 'delivered', now()->subDays(10));
        $this->webOrder('WEB-000002', 'cancelled', now()->subDays(2));
        $this->sms('due_reminder', 'Dear Karim, your due is 100 Tk.', now()->subDay());
        $this->sms('otp', 'Your code is ••••••', now()->subHours(2));
    }

    private function webOrder(string $number, string $status, \DateTimeInterface $placedAt): void
    {
        DB::table('orders')->insert([
            'id' => (string) Str::uuid7(), 'organization_id' => $this->org->id, 'number' => $number, 'branch_id' => $this->branchId,
            'store_id' => $this->storeId, 'customer_id' => $this->karim->id, 'status' => $status, 'payment_status' => 'paid', 'payment_method' => 'cod',
            'shipping_method_name' => 'Inside Dhaka', 'currency' => 'BDT', 'tax_mode' => 'exclusive', 'subtotal' => '500.00', 'tax_total' => '0.00',
            'shipping_total' => '0.00', 'cod_fee' => '0.00', 'total' => '500.00', 'cost_total' => '0.00', 'paid_total' => '500.00', 'refunded_total' => '0.00',
            'contact_name' => 'Karim Ahmed', 'contact_email' => 'karim@example.com', 'contact_phone' => '01812345678', 'placed_at' => $placedAt, 'created_at' => $placedAt, 'updated_at' => $placedAt,
        ]);
    }

    private function sms(string $purpose, string $body, \DateTimeInterface $at): void
    {
        DB::table('sms_messages')->insert([
            'id' => (string) Str::uuid7(), 'organization_id' => $this->org->id, 'to_phone' => '01812345678', 'purpose' => $purpose, 'body' => $body,
            'segments' => 1, 'encoding' => 'gsm', 'driver' => 'log', 'status' => 'sent', 'created_at' => $at, 'updated_at' => $at,
        ]);
    }

    /** @param list<string> $permissions */
    private function userWith(string $role, array $permissions): User
    {
        $role = $this->inTenant($this->org, function () use ($role, $permissions) {
            $model = Role::query()->create(['name' => $role]);
            $model->permissions()->sync($permissions);

            return $model;
        });

        return $this->createUserWithRole($this->org, $role, [$this->branchId]);
    }

    /** @return list<array<string, mixed>> */
    private function timeline(Customer $customer, string $query = ''): array
    {
        return $this->getJson("/api/v1/customers/{$customer->id}/timeline".($query === '' ? '' : "?{$query}"))->assertOk()->json('data.events');
    }

    public function test_the_customer_comes_with_figures_and_archived_customers_open_too(): void
    {
        $this->getJson("/api/v1/customers/{$this->rahim->id}")->assertOk()
            ->assertJsonPath('data.figures.due', '265.00')
            ->assertJsonPath('data.figures.total_spent', '30.00')
            ->assertJsonPath('data.figures.orders_count', 1)
            ->assertJsonPath('data.has_online_account', false);

        $this->deleteJson("/api/v1/customers/{$this->karim->id}")->assertNoContent();
        $this->getJson("/api/v1/customers/{$this->karim->id}")->assertOk()
            ->assertJsonPath('data.figures.orders_count', 1)
            ->assertJsonPath('data.figures.total_spent', '1000.00');
        $this->assertNotNull($this->getJson("/api/v1/customers/{$this->karim->id}")->json('data.archived_at'));
        $this->assertCount(4, $this->timeline($this->karim));

        // Without sales.view: no figures.
        $this->actingAsUser($this->userWith('Viewer', ['customers.view']));
        $this->assertNull($this->getJson("/api/v1/customers/{$this->rahim->id}")->assertOk()->json('data.figures'));
    }

    public function test_the_timeline_merges_every_module_newest_first(): void
    {
        $events = $this->timeline($this->rahim);
        $this->assertEqualsCanonicalizing(['sale', 'payment', 'joined'], array_column($events, 'type'));
        $this->assertSame(array_column($events, 'at'), collect($events)->pluck('at')->sortDesc()->values()->all());
        $sale = collect($events)->firstWhere('type', 'sale');
        $this->assertSame(['30.00', '20.00', 'BDT', 'completed'], [$sale['amount'], $sale['due'], $sale['currency'], $sale['status']]);
        $this->assertNotNull($sale['actor']['name']);
        $payment = collect($events)->firstWhere('type', 'payment');
        $this->assertSame(['5.00', 'cash', 'Slip 7'], [$payment['amount'], $payment['kind'], $payment['text']]);

        // Store credit and points that moved on their own; points earned on the sale stay on the Loyalty tab.
        $this->postJson("/api/v1/customers/{$this->rahim->id}/store-credit/adjustments", ['amount' => '50', 'reason' => 'Goodwill'], ['Idempotency-Key' => (string) Str::uuid()])->assertSuccessful();
        $this->postJson("/api/v1/loyalty/customers/{$this->rahim->id}/adjust", ['points' => 20, 'notes' => 'Welcome gift'])->assertCreated();
        $events = collect($this->timeline($this->rahim));
        $credit = $events->firstWhere('type', 'store_credit');
        $this->assertSame(['adjustment', '50.00', 'BDT'], [$credit['kind'], $credit['amount'], $credit['currency']]);
        $points = $events->where('type', 'loyalty')->values();
        $this->assertCount(1, $points);
        $this->assertSame(['adjustment', 20, 'Welcome gift'], [$points[0]['kind'], $points[0]['points'], $points[0]['text']]);

        // Sign-in codes are left out.
        $karim = $this->timeline($this->karim);
        $this->assertSame(['sms', 'web_order', 'web_order', 'joined'], array_column($karim, 'type'));
        $this->assertSame(['due_reminder', 'Dear Karim, your due is 100 Tk.'], [$karim[0]['kind'], $karim[0]['text']]);
        $this->assertSame(['WEB-000002', 'cancelled', 'Cancelled'], [$karim[1]['number'], $karim[1]['status'], $karim[1]['status_label']]);
    }

    public function test_the_timeline_comes_a_page_at_a_time(): void
    {
        $first = $this->getJson("/api/v1/customers/{$this->karim->id}/timeline?limit=2")->assertOk()->json('data');
        $this->assertSame(['sms', 'web_order'], array_column($first['events'], 'type'));
        $this->assertNotNull($first['next_before']);

        $second = $this->getJson("/api/v1/customers/{$this->karim->id}/timeline?limit=2&before=".urlencode($first['next_before']))->assertOk()->json('data');
        $this->assertSame('WEB-000001', $second['events'][0]['number']);
        $this->assertSame(['web_order', 'joined'], array_column($second['events'], 'type'));
        $this->assertNull($second['next_before']);

        // Events of one moment are never split across pages.
        $at = now()->subDays(5);
        $this->webOrder('WEB-000003', 'delivered', $at);
        $this->webOrder('WEB-000004', 'delivered', $at);
        $page = $this->getJson("/api/v1/customers/{$this->karim->id}/timeline?limit=3")->assertOk()->json('data');
        $this->assertSame(['sms', 'web_order'], array_column($page['events'], 'type'));
        $rest = $this->getJson("/api/v1/customers/{$this->karim->id}/timeline?limit=3&before=".urlencode($page['next_before']))->assertOk()->json('data');
        $this->assertEqualsCanonicalizing(['WEB-000003', 'WEB-000004', 'WEB-000001'], array_column($rest['events'], 'number'));
    }

    public function test_the_timeline_shows_only_what_the_viewer_may_see(): void
    {
        $this->actingAsUser($this->userWith('Viewer', ['customers.view']));
        $this->assertSame(['joined'], array_column($this->timeline($this->rahim), 'type'));
        $this->assertSame(['joined'], array_column($this->timeline($this->karim), 'type'));

        $this->actingAsUser($this->userWith('Collector', ['customers.view', 'payments.view']));
        $this->assertEqualsCanonicalizing(['sale', 'payment', 'joined'], array_column($this->timeline($this->rahim), 'type'));
        $this->assertSame(['joined'], array_column($this->timeline($this->karim), 'type'));

        $this->actingAsUser($this->userWith('Online desk', ['customers.view', 'web_orders.view', 'sms.view']));
        $this->assertSame(['sms', 'web_order', 'web_order', 'joined'], array_column($this->timeline($this->karim), 'type'));

        // Another organization's customer is not there.
        ['admin' => $otherAdmin] = $this->provisionTenant('Beta');
        $this->actingAsUser($otherAdmin);
        $this->getJson("/api/v1/customers/{$this->rahim->id}/timeline")->assertNotFound();
        $this->getJson("/api/v1/customers/{$this->rahim->id}/notes")->assertNotFound();
    }

    public function test_staff_notes_pinned_first_with_their_author_and_on_the_timeline(): void
    {
        $first = $this->postJson("/api/v1/customers/{$this->rahim->id}/notes", ['body' => '  Prefers delivery after 5pm  '])->assertCreated()
            ->assertJsonPath('data.body', 'Prefers delivery after 5pm')
            ->assertJsonPath('data.is_pinned', false)
            ->assertJsonPath('data.can_change', true)
            ->json('data');
        $this->assertNotNull($first['author']['name']);
        $pinned = $this->postJson("/api/v1/customers/{$this->rahim->id}/notes", ['body' => 'Ask before giving credit', 'is_pinned' => true])->assertCreated()->json('data');
        $this->postJson("/api/v1/customers/{$this->rahim->id}/notes", ['body' => '   '])->assertUnprocessable()->assertJsonValidationErrors('body', 'error.details');
        $this->postJson("/api/v1/customers/{$this->rahim->id}/notes", ['body' => str_repeat('a', 2001)])->assertUnprocessable();

        $this->travel(1)->minutes();
        $this->postJson("/api/v1/customers/{$this->rahim->id}/notes", ['body' => 'Called about the due'])->assertCreated();
        $this->assertSame(
            ['Ask before giving credit', 'Called about the due', 'Prefers delivery after 5pm'],
            array_column($this->getJson("/api/v1/customers/{$this->rahim->id}/notes")->assertOk()->json('data'), 'body'),
        );
        $note = collect($this->timeline($this->rahim))->firstWhere('type', 'note');
        $this->assertSame(['Called about the due', false], [$note['text'], $note['pinned']]);
        $this->assertTrue($this->inTenant($this->org, fn () => AuditLog::query()->where('action', 'customer.note_added')->count() === 3));

        $this->patchJson("/api/v1/customer-notes/{$pinned['id']}", ['is_pinned' => false, 'body' => 'Ask the owner before giving credit'])->assertOk()
            ->assertJsonPath('data.is_pinned', false)
            ->assertJsonPath('data.body', 'Ask the owner before giving credit');
        $this->assertTrue($this->inTenant($this->org, fn () => AuditLog::query()->where('action', 'customer.note_updated')->exists()));
        $this->deleteJson("/api/v1/customer-notes/{$first['id']}")->assertNoContent();
        $this->assertTrue($this->inTenant($this->org, fn () => AuditLog::query()->where('action', 'customer.note_deleted')->exists()));
        $this->assertCount(2, $this->getJson("/api/v1/customers/{$this->rahim->id}/notes")->json('data'));
    }

    public function test_who_may_write_change_and_remove_notes(): void
    {
        $adminNote = $this->postJson("/api/v1/customers/{$this->rahim->id}/notes", ['body' => 'VIP'])->assertCreated()->json('data.id');

        // A viewer reads notes but may not write them.
        $this->actingAsUser($this->userWith('Viewer', ['customers.view']));
        $this->getJson("/api/v1/customers/{$this->rahim->id}/notes")->assertOk()->assertJsonPath('data.0.can_change', false);
        $this->postJson("/api/v1/customers/{$this->rahim->id}/notes", ['body' => 'Hello'])->assertForbidden();

        // A cashier writes notes and changes only their own.
        $cashier = $this->userWith('Front desk', ['customers.view', 'customers.create']);
        $this->actingAsUser($cashier);
        $own = $this->postJson("/api/v1/customers/{$this->rahim->id}/notes", ['body' => 'Paid by bKash usually'])->assertCreated()->json('data.id');
        $this->patchJson("/api/v1/customer-notes/{$adminNote}", ['is_pinned' => true])->assertForbidden();
        $this->deleteJson("/api/v1/customer-notes/{$adminNote}")->assertForbidden();
        $this->patchJson("/api/v1/customer-notes/{$own}", ['is_pinned' => true])->assertOk()->assertJsonPath('data.is_pinned', true);
        $this->patchJson("/api/v1/customer-notes/{$own}", ['body' => ''])->assertUnprocessable();

        // customers.manage changes anyone's.
        $this->actingAsUser($this->admin);
        $this->deleteJson("/api/v1/customer-notes/{$own}")->assertNoContent();

        // Another organization's note is not there.
        ['admin' => $otherAdmin] = $this->provisionTenant('Beta');
        $this->actingAsUser($otherAdmin);
        $this->patchJson("/api/v1/customer-notes/{$adminNote}", ['is_pinned' => true])->assertNotFound();
        $this->deleteJson("/api/v1/customer-notes/{$adminNote}")->assertNotFound();
    }
}
