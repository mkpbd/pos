<?php

namespace App\Modules\Customers\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Customers\Infrastructure\Models\CustomerGroup;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Sales\Application\Services\CustomerCredit;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * CU1: the customer list's figures (due, total spent, orders, last purchase, online account),
 * the filters and sorts on them, who sees them, and the bulk group / text message changes.
 */
class CustomerListFiguresTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    private Organization $org;

    private User $admin;

    private string $branchId;

    private string $storeId;

    private Customer $rahim;

    private Customer $karim;

    private Customer $salma;

    protected function setUp(): void
    {
        parent::setUp();
        config(['logging.channels.sms' => config('logging.channels.null')]);
        ['admin' => $this->admin, 'organization' => $this->org, 'branch' => $branch] = $this->provisionTenant('Alpha');
        $this->branchId = $branch->id;
        $this->actingAsUser($this->admin);
        $this->storeId = $this->mainStoreId($this->org);

        // Rahim: 250 opening balance, bought 30.00 in the shop with 10 paid (20 due), then paid 5.
        $this->rahim = $this->customer($this->org, 'Rahim Uddin', '1000', null, '250');
        $juice = $this->sellable($this->org, 'Mango Juice', '15.00');
        $this->stockUp($this->storeId, $juice, '10');
        $this->checkout($this->cart($this->storeId, [[$juice, '2']], [['cash', '10']], ['customer_id' => $this->rahim->id]))->assertCreated();
        $this->postJson('/api/v1/customer-payments', ['customer_id' => $this->rahim->id, 'branch_id' => $this->branchId, 'amount' => '5', 'method' => 'cash'], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();

        // Karim: joined 100 days ago, one delivered web order 10 days ago (500 paid, 100 refunded) and a cancelled one.
        $this->karim = $this->customer($this->org, 'Karim Ahmed');
        $this->inTenant($this->org, fn () => $this->karim->forceFill(['created_at' => now()->subDays(100), 'phone' => '01812345678'])->save());
        $this->webOrder($this->karim, 'WEB-000001', 'delivered', '500.00', '100.00', now()->subDays(10));
        $this->webOrder($this->karim, 'WEB-000002', 'cancelled', '0.00', '0.00', now()->subDays(2));

        // Salma: joined today, never bought.
        $this->salma = $this->customer($this->org, 'Salma Begum');
    }

    private function webOrder(Customer $customer, string $number, string $status, string $paid, string $refunded, \DateTimeInterface $placedAt): void
    {
        DB::table('orders')->insert([
            'id' => (string) Str::uuid7(), 'organization_id' => $this->org->id, 'number' => $number, 'branch_id' => $this->branchId,
            'store_id' => $this->storeId, 'customer_id' => $customer->id, 'status' => $status, 'payment_status' => 'paid', 'payment_method' => 'cod',
            'shipping_method_name' => 'Inside Dhaka', 'currency' => 'BDT', 'tax_mode' => 'exclusive', 'subtotal' => '500.00', 'tax_total' => '0.00',
            'shipping_total' => '0.00', 'cod_fee' => '0.00', 'total' => '500.00', 'cost_total' => '0.00', 'paid_total' => $paid, 'refunded_total' => $refunded,
            'contact_name' => $customer->name, 'contact_email' => 'karim@example.com', 'contact_phone' => '01812345678', 'placed_at' => $placedAt, 'created_at' => $placedAt, 'updated_at' => $placedAt,
        ]);
    }

    /** A user who may see customers but not sales and may not change customers. */
    private function viewer(): User
    {
        $role = $this->inTenant($this->org, function () {
            $role = Role::query()->create(['name' => 'Customer viewer']);
            $role->permissions()->sync(['customers.view']);

            return $role;
        });

        return $this->createUserWithRole($this->org, $role, [$this->branchId]);
    }

    /** @return array<string, array<string, mixed>> list rows by name */
    private function rows(string $query = ''): array
    {
        $rows = $this->getJson('/api/v1/customers'.($query === '' ? '' : "?{$query}"))->assertOk()->json('data');

        return collect($rows)->keyBy('name')->all();
    }

    /** @return list<string> */
    private function names(string $query): array
    {
        return array_column($this->getJson("/api/v1/customers?{$query}")->assertOk()->json('data'), 'name');
    }

    public function test_rows_carry_due_spent_orders_and_last_purchase_from_shop_and_web(): void
    {
        $rows = $this->rows();
        $this->assertSame(['265.00', '30.00', 1], [$rows['Rahim Uddin']['figures']['due'], $rows['Rahim Uddin']['figures']['total_spent'], $rows['Rahim Uddin']['figures']['orders_count']]);
        $this->assertNotNull($rows['Rahim Uddin']['figures']['last_purchase_at']);
        // The list's due is what the till and the statement use.
        $this->assertSame('265.00', $this->inTenant($this->org, fn () => app(CustomerCredit::class)->outstanding(['id' => $this->rahim->id, 'opening_balance' => '250.00'])));

        $this->assertSame(['0.00', '400.00', 1], [$rows['Karim Ahmed']['figures']['due'], $rows['Karim Ahmed']['figures']['total_spent'], $rows['Karim Ahmed']['figures']['orders_count']]);
        $this->assertSame(now()->subDays(10)->toDateString(), substr($rows['Karim Ahmed']['figures']['last_purchase_at'], 0, 10));
        $this->assertSame(['due' => '0.00', 'overdue' => '0.00', 'pay_by' => null, 'total_spent' => '0.00', 'orders_count' => 0, 'last_purchase_at' => null], $rows['Salma Begum']['figures']);
        $this->assertFalse($rows['Salma Begum']['has_online_account']);
    }

    public function test_filters_and_sorts_on_the_figures(): void
    {
        $this->assertSame(['Rahim Uddin'], $this->names('due=1'));
        // Karim's last purchase was 10 days ago; Salma joined today; Rahim bought today.
        $this->assertSame([], $this->names('inactive_days=30'));
        $this->inTenant($this->org, fn () => DB::table('orders')->update(['placed_at' => now()->subDays(45)]));
        $this->assertSame(['Karim Ahmed'], $this->names('inactive_days=30'));

        $this->assertSame(['Rahim Uddin', 'Karim Ahmed', 'Salma Begum'], $this->names('sort=-due'));
        $this->assertSame(['Karim Ahmed', 'Rahim Uddin', 'Salma Begum'], $this->names('sort=-total_spent'));
        // Never bought goes last both ways.
        $this->assertSame(['Rahim Uddin', 'Karim Ahmed', 'Salma Begum'], $this->names('sort=-last_purchase_at'));
        $this->assertSame(['Karim Ahmed', 'Rahim Uddin', 'Salma Begum'], $this->names('sort=last_purchase_at'));

        $this->assertSame(['Karim Ahmed'], $this->names('joined_to='.now()->subDays(50)->toDateString()));
        $this->assertSame(['Rahim Uddin', 'Salma Begum'], $this->names('joined_from='.now()->toDateString()));
        $this->assertSame(['Karim Ahmed', 'Salma Begum'], $this->names("ids[]={$this->karim->id}&ids[]={$this->salma->id}"));
        $this->assertSame([], $this->names('online_account=1'));
        $this->assertSame(3, count($this->names('online_account=0')));
        $this->assertSame(['Rahim Uddin'], $this->names('search=Rahim&sort=-due'));

        // Loyalty tiers by their minimum: Bronze 0, Silver 100, Gold 500; Karim has 150 lifetime points.
        foreach (['Bronze' => 0, 'Silver' => 100, 'Gold' => 500] as $name => $min) {
            DB::table('loyalty_tiers')->insert(['id' => (string) Str::uuid7(), 'organization_id' => $this->org->id, 'name' => $name, 'min_points' => $min, 'bonus_percent' => 0, 'created_at' => now(), 'updated_at' => now()]);
        }
        DB::table('loyalty_accounts')->insert(['id' => (string) Str::uuid7(), 'organization_id' => $this->org->id, 'customer_id' => $this->karim->id, 'balance' => 150, 'lifetime_earned' => 150, 'created_at' => now(), 'updated_at' => now()]);
        $this->assertSame(['Rahim Uddin', 'Salma Begum'], $this->names('tier=0'));
        $this->assertSame(['Karim Ahmed'], $this->names('tier=100'));
        $this->assertSame([], $this->names('tier=500'));
        $this->assertSame([], $this->names('tier=42'));

        $this->getJson('/api/v1/customers?sort=-phone')->assertUnprocessable();
        $this->getJson('/api/v1/customers?inactive_days=7')->assertUnprocessable();
    }

    public function test_money_figures_need_sales_view_and_stay_in_the_organization(): void
    {
        $this->actingAsUser($this->viewer());
        $row = $this->getJson('/api/v1/customers')->assertOk()->json('data.0');
        $this->assertArrayNotHasKey('figures', $row);
        $this->assertArrayHasKey('has_online_account', $row);
        $this->getJson('/api/v1/customers?sort=-due')->assertForbidden();
        $this->getJson('/api/v1/customers?due=1')->assertForbidden();
        $this->getJson('/api/v1/customers?inactive_days=30')->assertForbidden();

        // Another organization's customers and sales never show or count.
        ['admin' => $otherAdmin, 'organization' => $other] = $this->provisionTenant('Beta');
        $this->customer($other, 'Beta Buyer', '0', null, '999');
        $this->actingAsUser($otherAdmin);
        $this->assertSame(['Beta Buyer'], array_column($this->getJson('/api/v1/customers?sort=-due')->assertOk()->json('data'), 'name'));
        $this->actingAsUser($this->admin);
        $this->assertSame(['Rahim Uddin', 'Karim Ahmed', 'Salma Begum'], $this->names('sort=-due'));
        $this->postJson('/api/v1/customers/bulk/group', ['customer_ids' => [$this->rahim->id, Customer::query()->withoutGlobalScopes()->where('name', 'Beta Buyer')->value('id')], 'customer_group_id' => null])
            ->assertUnprocessable()->assertJsonValidationErrors(['customer_ids'], 'error.details');
    }

    public function test_selected_customers_are_put_in_a_group_and_texted(): void
    {
        $vip = $this->inTenant($this->org, fn () => CustomerGroup::query()->create(['name' => 'VIP', 'discount_percent' => '5']));
        $ids = [$this->rahim->id, $this->karim->id];
        $this->postJson('/api/v1/customers/bulk/group', ['customer_ids' => $ids, 'customer_group_id' => $vip->id])->assertOk()->assertJsonPath('data.changed', 2);
        $this->postJson('/api/v1/customers/bulk/group', ['customer_ids' => $ids, 'customer_group_id' => $vip->id])->assertOk()->assertJsonPath('data.changed', 0);
        $this->assertSame(['Karim Ahmed', 'Rahim Uddin'], $this->names("customer_group_id={$vip->id}"));
        $this->assertSame(2, AuditLog::query()->withoutGlobalScopes()->where('action', 'customer.updated')->where('context->bulk', true)->count());
        $this->postJson('/api/v1/customers/bulk/group', ['customer_ids' => $ids, 'customer_group_id' => (string) Str::uuid()])->assertUnprocessable();
        $this->postJson('/api/v1/customers/bulk/group', ['customer_ids' => [$this->rahim->id], 'customer_group_id' => null])->assertOk()->assertJsonPath('data.changed', 1);

        // Texting needs SMS set up; Rahim has no phone, Karim has one.
        $text = fn (array $body, ?string $key = null) => $this->postJson('/api/v1/customers/bulk/message', $body, ['Idempotency-Key' => $key ?? (string) Str::uuid()]);
        $text(['customer_ids' => $ids, 'message' => 'Eid sale, {name}!'])->assertStatus(422)->assertJsonPath('error.code', 'SMS_NOT_READY');
        $this->patchJson('/api/v1/sms/settings', ['is_enabled' => true, 'driver' => 'log'])->assertOk();
        $key = (string) Str::uuid();
        $text(['customer_ids' => $ids, 'message' => 'Eid sale, {name}!'], $key)->assertCreated()->assertJsonPath('data', ['queued' => 1, 'skipped' => 1]);
        $text(['customer_ids' => $ids, 'message' => 'Eid sale, {name}!'], $key)->assertCreated();
        $messages = DB::table('sms_messages')->where('purpose', 'customer_message')->get();
        $this->assertCount(1, $messages, 'A retry with the same key texts nobody twice.');
        $this->assertSame([$this->karim->id, 'Eid sale, Karim Ahmed!'], [$messages[0]->related_id, $messages[0]->body]);
        $this->assertSame(1, AuditLog::query()->withoutGlobalScopes()->where('action', 'customer.message_sent')->count());

        $this->actingAsUser($this->viewer());
        $text(['customer_ids' => $ids, 'message' => 'x'])->assertForbidden();
        $this->postJson('/api/v1/customers/bulk/group', ['customer_ids' => $ids, 'customer_group_id' => null])->assertForbidden();
    }
}
