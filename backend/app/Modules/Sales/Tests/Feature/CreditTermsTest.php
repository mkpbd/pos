<?php

namespace App\Modules\Sales\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Customers\Infrastructure\Models\CustomerGroup;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Pos\Infrastructure\Models\PosApproval;
use App\Modules\Pos\Tests\Concerns\InteractsWithTills;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Sales\Application\Services\CustomerOverdue;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * CT1: members buy on credit within their group's (or their own) limit, each credit sale gets a
 * pay-by date, overdue debt stops new credit, and a manager can let a sale pass with a PIN.
 */
class CreditTermsTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, InteractsWithTills, RefreshDatabase;

    private Organization $org;

    private User $admin;

    private User $manager;

    private User $cashier;

    private string $branchId;

    private string $store;

    private ProductVariant $rice;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2027-03-01 06:00:00');
        ['admin' => $this->admin, 'organization' => $this->org, 'branch' => $branch] = $this->provisionTenant();
        $this->branchId = $branch->id;
        $this->store = $this->mainStoreId($this->org);
        $this->manager = $this->setPin($this->createUserWithRole($this->org, SystemRole::BranchManager, [$branch->id]), '4713');
        $this->cashier = $this->createUserWithRole($this->org, SystemRole::Cashier, [$branch->id]);
        $this->rice = $this->sellable($this->org, 'Rice', '100.00');
        $this->actingAsUser($this->admin);
        $this->stockUp($this->store, $this->rice, '1000');
    }

    /** @param array<string, mixed> $attributes */
    private function member(?string $groupLimit, ?int $days = null, array $attributes = []): Customer
    {
        return $this->inTenant($this->org, function () use ($groupLimit, $days, $attributes) {
            $group = CustomerGroup::query()->create(['name' => 'Members '.uniqid(), 'credit_limit' => $groupLimit, 'credit_days' => $days]);

            return Customer::query()->create($attributes + ['code' => uniqid('C'), 'name' => 'Rahim', 'customer_group_id' => $group->id]);
        });
    }

    /** Sells `$quantity` × 100.00 with `$paid` in cash; the rest stays due. @param array<string, mixed> $extra */
    private function sell(Customer $customer, string $quantity, ?string $paid = null, array $extra = []): TestResponse
    {
        return $this->checkout($this->cart($this->store, [[$this->rice, $quantity]], $paid === null ? [] : [['cash', $paid]], ['customer_id' => $customer->id] + $extra));
    }

    private function pay(Customer $customer, string $amount): void
    {
        $this->openSession($this->admin, $this->branchId);
        $this->postJson('/api/v1/customer-payments', ['customer_id' => $customer->id, 'branch_id' => $this->branchId, 'amount' => $amount, 'method' => 'cash'], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
    }

    /** @return array{overdue: string, pay_by: ?string} */
    private function overdue(Customer $customer): array
    {
        $alone = $this->inTenant($this->org, fn () => app(CustomerOverdue::class)->of([$customer->id])[$customer->id]);
        // The customer list shows the same figures.
        $row = $this->getJson("/api/v1/customers?ids[]={$customer->id}")->assertOk()->json('data.0.figures');
        $this->assertSame($alone, ['overdue' => $row['overdue'], 'pay_by' => $row['pay_by']]);

        return $alone;
    }

    public function test_a_member_follows_the_groups_limit_and_days_until_they_have_their_own(): void
    {
        $member = $this->member('500', 15);
        $this->getJson("/api/v1/customers/{$member->id}")->assertOk()
            ->assertJsonPath('data.credit_limit', '500.00')->assertJsonPath('data.credit_limit_from', 'group')
            ->assertJsonPath('data.group.credit_days', 15);

        $this->postJson('/api/v1/pos/price', $this->cart($this->store, [[$this->rice, '1']], [], ['customer_id' => $member->id]))->assertOk()
            ->assertJsonPath('data.customer.credit', ['outstanding' => '0.00', 'held' => '0.00', 'credit_limit' => '500.00', 'available' => '500.00', 'overdue' => '0.00', 'pay_by' => null, 'due_date' => '2027-03-16']);
        $this->sell($member, '5')->assertCreated()->assertJsonPath('data.due_total', '500.00')
            ->assertJsonPath('data.due_date', '2027-03-16')->assertJsonPath('data.credit_approved_by', null);
        $this->sell($member, '1')->assertUnprocessable()->assertJsonPath('error.code', 'CREDIT_LIMIT_EXCEEDED')->assertJsonPath('error.details.credit_limit', '500.00');

        // Their own limit wins; 0 of their own means no credit, blank goes back to the group.
        $this->patchJson("/api/v1/customers/{$member->id}", ['credit_limit' => '800'])->assertOk()
            ->assertJsonPath('data.credit_limit', '800.00')->assertJsonPath('data.credit_limit_from', 'customer');
        $this->sell($member, '3')->assertCreated();
        $this->patchJson("/api/v1/customers/{$member->id}", ['credit_limit' => '0'])->assertOk()->assertJsonPath('data.credit_limit', '0.00');
        $this->patchJson("/api/v1/customers/{$member->id}", ['credit_limit' => null])->assertOk()->assertJsonPath('data.credit_limit', '500.00');
        // Without a group limit: nothing on credit, and 30 days when it is allowed.
        $this->sell($this->member(null), '1')->assertUnprocessable()->assertJsonPath('error.code', 'CREDIT_LIMIT_EXCEEDED');
        $this->sell($this->member('100'), '1')->assertCreated()->assertJsonPath('data.due_date', '2027-03-31');
        // A sale paid in full has no pay-by date.
        $this->sell($member, '1', '100')->assertCreated()->assertJsonPath('data.due_date', null);
    }

    public function test_group_terms_are_saved_validated_and_audited(): void
    {
        $id = $this->postJson('/api/v1/customer-groups', ['name' => 'Gold', 'credit_limit' => '5000', 'credit_days' => 45])->assertCreated()
            ->assertJsonPath('data.credit_limit', '5000.00')->assertJsonPath('data.credit_days', 45)->json('data.id');
        foreach ([['credit_limit' => '-1'], ['credit_limit' => '1.234'], ['credit_days' => 0], ['credit_days' => 366]] as $bad) {
            $this->patchJson("/api/v1/customer-groups/{$id}", $bad)->assertUnprocessable()->assertJsonValidationErrors(array_keys($bad), 'error.details');
        }
        $this->patchJson("/api/v1/customer-groups/{$id}", ['credit_limit' => null])->assertOk()->assertJsonPath('data.credit_limit', null)->assertJsonPath('data.credit_days', 45);
        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'customer_group.updated')->where('subject_id', $id)->firstOrFail();
        $this->assertSame(['credit_limit' => '5000.00'], $audit->old_values);

        $this->actingAsUser($this->cashier);
        $this->patchJson("/api/v1/customer-groups/{$id}", ['credit_limit' => '1'])->assertForbidden();
    }

    public function test_a_debt_is_overdue_the_day_after_its_pay_by_date_and_stops_new_credit(): void
    {
        $member = $this->member('1000', 10);
        $this->sell($member, '3')->assertCreated(); // 300 due by 11 March
        $this->assertSame(['overdue' => '0.00', 'pay_by' => '2027-03-11'], $this->overdue($member));

        $this->travelTo('2027-03-11 17:59:00'); // 23:59 in Dhaka: still in time
        $this->assertSame('0.00', $this->overdue($member)['overdue']);
        $this->getJson('/api/v1/customers?overdue=1')->assertOk()->assertJsonCount(0, 'data');

        $this->travelTo('2027-03-11 18:01:00'); // 12 March in Dhaka
        $this->assertSame(['overdue' => '300.00', 'pay_by' => '2027-03-11'], $this->overdue($member));
        $this->getJson('/api/v1/customers?overdue=1&sort=-overdue')->assertOk()->assertJsonPath('data.0.id', $member->id)->assertJsonCount(1, 'data');
        $this->sell($member, '1')->assertUnprocessable()->assertJsonPath('error.code', 'CREDIT_OVERDUE')
            ->assertJsonPath('error.details', ['overdue' => '300.00', 'pay_by' => '2027-03-11', 'due' => '100.00']);
        // Paid in full is always fine, and so is credit once the overdue debt is paid.
        $this->sell($member, '1', '100')->assertCreated();
        $this->pay($member, '299.99');
        $this->sell($member, '1')->assertUnprocessable()->assertJsonPath('error.details.overdue', '0.01');
        $this->pay($member, '0.01');
        $this->sell($member, '1')->assertCreated();
    }

    public function test_payments_settle_the_oldest_debt_first_and_returns_their_own_invoice(): void
    {
        // Owes 200 from before the shop used the system, then 300 and 400 on credit.
        $member = $this->member('5000', 10, ['opening_balance' => '200']);
        $first = $this->sell($member, '3')->assertCreated()->json('data');
        $this->travelTo('2027-03-06 06:00:00');
        $this->sell($member, '4')->assertCreated(); // due by 16 March

        // The opening balance has no pay-by date: 200 owed, never overdue by itself.
        $this->travelTo('2027-03-12 06:00:00');
        $this->assertSame(['overdue' => '300.00', 'pay_by' => '2027-03-11'], $this->overdue($member));
        $this->pay($member, '250'); // 200 to the opening balance, 50 to the first sale
        $this->assertSame(['overdue' => '250.00', 'pay_by' => '2027-03-11'], $this->overdue($member));

        // Goods of the first sale come back: only its own due gets smaller.
        $this->postJson('/api/v1/returns', ['sale_id' => $first['id'], 'lines' => [['sale_line_id' => $first['lines'][0]['id'], 'quantity' => '1']]], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
        $this->assertSame(['overdue' => '150.00', 'pay_by' => '2027-03-11'], $this->overdue($member));
        $this->pay($member, '150');
        $this->assertSame(['overdue' => '0.00', 'pay_by' => '2027-03-16'], $this->overdue($member));
        $this->travelTo('2027-03-20 06:00:00');
        $this->assertSame(['overdue' => '400.00', 'pay_by' => '2027-03-16'], $this->overdue($member));
        $this->pay($member, '400');
        $this->assertSame(['overdue' => '0.00', 'pay_by' => null], $this->overdue($member));
    }

    public function test_credit_sales_from_before_pay_by_dates_are_never_overdue_but_are_paid_first(): void
    {
        $member = $this->member('5000', 10);
        $old = $this->sell($member, '2')->assertCreated()->json('data.id');
        DB::table('sales')->where('id', $old)->update(['due_date' => null]);
        $this->assertSame(['overdue' => '0.00', 'pay_by' => null], $this->overdue($member));
        $this->sell($member, '1')->assertCreated();
        $this->travelTo('2027-06-01 06:00:00');
        $this->assertSame(['overdue' => '100.00', 'pay_by' => '2027-03-11'], $this->overdue($member));
        $this->pay($member, '200');
        $this->assertSame('100.00', $this->overdue($member)['overdue']);
        $this->pay($member, '100');
        $this->assertSame(['overdue' => '0.00', 'pay_by' => null], $this->overdue($member));

        // A cancelled sale owes nothing; an advance (negative opening balance) counts as paid.
        $ahead = $this->member('5000', 10, ['opening_balance' => '-150']);
        $this->sell($ahead, '2')->assertCreated();
        $cancelled = $this->sell($ahead, '1')->assertCreated()->json('data.id');
        $this->postJson("/api/v1/sales/{$cancelled}/cancel", ['reason' => 'Mistake'])->assertOk();
        $this->travelTo('2027-08-01 06:00:00');
        $this->assertSame('50.00', $this->overdue($ahead)['overdue']);
    }

    public function test_a_cashier_sells_on_credit_with_a_managers_pin_for_that_customer_and_amount_once(): void
    {
        $member = $this->member('500');
        $other = $this->member('500');
        $this->actingAsUser($this->cashier);
        $this->sell($member, '2')->assertUnprocessable()->assertJsonPath('error.code', 'CREDIT_SALE_NOT_ALLOWED');
        // Saying so is not enough without the permission.
        $this->sell($member, '2', null, ['credit_override' => true])->assertUnprocessable()->assertJsonPath('error.code', 'CREDIT_SALE_NOT_ALLOWED');

        $this->getJson("/api/v1/pos/approvers?action=credit&store_id={$this->store}")->assertOk()->assertJsonPath('data', [['id' => $this->manager->id, 'name' => $this->manager->name]]);
        $ask = fn (array $details) => $this->postJson('/api/v1/pos/approvals', ['action' => 'credit', 'approver_id' => $this->manager->id, 'pin' => '4713', 'store_id' => $this->store, 'details' => $details]);
        $ask(['customer_id' => $member->id])->assertUnprocessable()->assertJsonValidationErrors('details.due', 'error.details');
        $ask(['due' => '200'])->assertUnprocessable()->assertJsonValidationErrors('details.customer_id', 'error.details');
        $ask(['customer_id' => $this->manager->id, 'due' => '200'])->assertUnprocessable()->assertJsonValidationErrors('details.customer_id', 'error.details');
        $approval = $ask(['customer_id' => $member->id, 'due' => '200'])->assertCreated()->json('data.id');

        $with = ['credit_approval_id' => $approval];
        $this->sell($other, '2', null, $with)->assertUnprocessable()->assertJsonPath('error.code', 'APPROVAL_INVALID')->assertJsonPath('error.details.action', 'credit');
        $this->sell($member, '3', null, $with)->assertUnprocessable()->assertJsonPath('error.code', 'APPROVAL_INVALID');
        $sale = $this->sell($member, '2', null, $with)->assertCreated()
            ->assertJsonPath('data.credit_approved_by', ['id' => $this->manager->id, 'name' => $this->manager->name])->json('data.id');
        $this->assertSame($sale, $this->inTenant($this->org, fn () => PosApproval::query()->findOrFail($approval)->sale_id));
        $this->sell($member, '2', null, $with)->assertUnprocessable()->assertJsonPath('error.code', 'APPROVAL_INVALID');

        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'sale.credit_approved')->sole();
        $this->assertSame(['CREDIT_SALE_NOT_ALLOWED', $this->manager->id, '200.00'], [$audit->new_values['reason'], $audit->new_values['approved_by'], $audit->new_values['due']]);
    }

    public function test_the_audit_log_names_the_customers_terms_a_manager_let_pass(): void
    {
        $member = $this->member('300', 5);
        $this->sell($member, '3')->assertCreated();
        $this->actingAsUser($this->cashier);
        $reason = function (string $quantity) use ($member) {
            $approval = $this->postJson('/api/v1/pos/approvals', ['action' => 'credit', 'approver_id' => $this->manager->id, 'pin' => '4713', 'store_id' => $this->store, 'details' => ['customer_id' => $member->id, 'due' => '200']])->assertCreated()->json('data.id');
            // Without the approval the cashier is told the same as ever.
            $this->sell($member, $quantity)->assertUnprocessable()->assertJsonPath('error.code', 'CREDIT_SALE_NOT_ALLOWED');
            $sale = $this->sell($member, $quantity, null, ['credit_approval_id' => $approval])->assertCreated()->json('data.id');

            return AuditLog::query()->withoutGlobalScopes()->where('action', 'sale.credit_approved')->where('subject_id', $sale)->sole()->new_values['reason'];
        };
        $this->assertSame('CREDIT_LIMIT_EXCEEDED', $reason('1'));
        $this->travelTo('2027-04-01 06:00:00');
        $this->assertSame('CREDIT_OVERDUE', $reason('2'));
    }

    public function test_the_export_gives_only_a_customers_own_limit_because_it_can_be_imported_again(): void
    {
        $this->member('500', null, ['code' => 'A-FOLLOWS']);
        $this->member('500', null, ['code' => 'B-OWN', 'credit_limit' => '800']);
        $this->member('500', null, ['code' => 'C-BLOCKED', 'credit_limit' => '0']);
        $this->member(null, null, ['code' => 'D-NONE']);
        $file = $this->get('/api/v1/customers?export=csv&sort=code')->assertOk()->baseResponse->getFile()->getPathname();
        $rows = array_map(fn (string $line) => str_getcsv($line, ',', '"', ''), file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES));
        $own = array_search('Credit limit', $rows[0], true);
        $group = array_search('Group credit limit', $rows[0], true);
        $this->assertSame([['', '500.00'], ['800.00', '500.00'], ['0.00', '500.00'], ['', '']], array_map(fn (array $row) => [$row[$own], $row[$group]], array_slice($rows, 1)));
    }

    public function test_a_merge_keeps_the_duplicates_own_limit_unless_the_kept_customer_has_one(): void
    {
        $merge = function (?string $kept, ?string $duplicate) {
            $into = $this->member('10000', null, ['credit_limit' => $kept]);
            $from = $this->member('10000', null, ['credit_limit' => $duplicate]);
            $merged = $this->postJson("/api/v1/customers/{$into->id}/merge", ['from' => $from->id])->assertOk()->json('data');

            return [$merged['credit_limit'], $merged['credit_limit_from']];
        };
        $this->assertSame(['0.00', 'customer'], $merge(null, '0'));
        $this->assertSame(['500.00', 'customer'], $merge(null, '500'));
        $this->assertSame(['0.00', 'customer'], $merge('0', '500'));
        $this->assertSame(['10000.00', 'group'], $merge(null, null));
    }

    public function test_an_approval_is_not_used_up_when_the_sale_fails(): void
    {
        $member = $this->member('500');
        $this->actingAsUser($this->cashier);
        $approval = $this->postJson('/api/v1/pos/approvals', ['action' => 'credit', 'approver_id' => $this->manager->id, 'pin' => '4713', 'store_id' => $this->store, 'details' => ['customer_id' => $member->id, 'due' => '200000']])->assertCreated()->json('data.id');
        $this->sell($member, '2000', null, ['credit_approval_id' => $approval])->assertUnprocessable()->assertJsonPath('error.code', 'INSUFFICIENT_STOCK');
        $this->assertNull($this->inTenant($this->org, fn () => PosApproval::query()->findOrFail($approval)->used_at));
        $this->assertSame(0, $this->inTenant($this->org, fn () => Sale::query()->count()));
        $this->sell($member, '2', null, ['credit_approval_id' => $approval])->assertCreated();
    }

    public function test_a_manager_passes_the_terms_only_on_purpose(): void
    {
        $member = $this->member('100', 5);
        $this->actingAsUser($this->manager);
        $this->sell($member, '2')->assertUnprocessable()->assertJsonPath('error.code', 'CREDIT_LIMIT_EXCEEDED');
        $this->sell($member, '2', null, ['credit_override' => true])->assertCreated()->assertJsonPath('data.credit_approved_by.id', $this->manager->id);
        $this->travelTo('2027-04-01 06:00:00');
        $this->sell($member, '1')->assertUnprocessable()->assertJsonPath('error.code', 'CREDIT_OVERDUE');
        $this->sell($member, '1', null, ['credit_override' => true])->assertCreated();
        // Within the terms nobody is named, whatever the till sends.
        $this->sell($this->member('100'), '1', null, ['credit_override' => true])->assertCreated()->assertJsonPath('data.credit_approved_by', null);
    }

    public function test_overdue_is_kept_to_people_who_see_sales_and_to_the_organization(): void
    {
        $member = $this->member('500', 5);
        $this->sell($member, '1')->assertCreated();
        $this->travelTo('2027-04-01 06:00:00');
        ['admin' => $outsider] = $this->provisionTenant('Other');
        $this->actingAsUser($outsider);
        $this->getJson('/api/v1/customers?overdue=1')->assertOk()->assertJsonCount(0, 'data');

        $this->actingAsUser($this->createUserWithRole($this->org, SystemRole::OnlineStoreManager, [$this->branchId]));
        $this->getJson('/api/v1/customers?overdue=1')->assertForbidden();
        $this->getJson('/api/v1/customers?sort=-overdue')->assertForbidden();
        $this->getJson('/api/v1/customers')->assertOk()->assertJsonMissingPath('data.0.figures');
    }
}
