<?php

namespace App\Modules\Sales\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Payments\Infrastructure\Models\Payment;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Sales\Application\Services\CustomerOverdue;
use App\Modules\Sales\Infrastructure\Models\CustomerPayment;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Sales\Presentation\Http\Support\PublicReceiptPresenter;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use LogicException;
use Tests\TestCase;

/**
 * CT2: collecting dues at the till — receipts keep what the customer owed before them, and a
 * payment recorded by mistake is voided: drawer, dues, reports and books all go back.
 */
class CollectDuesTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    private Organization $org;

    private User $admin;

    private string $branchId;

    private string $store;

    private ProductVariant $rice;

    private Customer $rahim;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2027-03-01 06:00:00');
        ['admin' => $this->admin, 'organization' => $this->org, 'branch' => $branch] = $this->provisionTenant();
        $this->branchId = $branch->id;
        $this->store = $this->mainStoreId($this->org);
        $this->rice = $this->sellable($this->org, 'Rice', '100.00');
        $this->rahim = $this->customer($this->org, 'Rahim', creditLimit: '5000', openingBalance: '50');
        $this->actingAsUser($this->admin);
        $this->stockUp($this->store, $this->rice, '100');
    }

    /** Sells `$quantity` × 100.00 with `$cash` paid; the rest stays due. @return array<string, mixed> */
    private function sell(string $quantity, string $cash = '0', ?string $customerId = null): array
    {
        $customerId ??= $this->rahim->id;

        return $this->checkout($this->cart($this->store, [[$this->rice, $quantity]], $cash === '0' ? [] : [['cash', $cash]], ['customer_id' => $customerId]))
            ->assertCreated()->json('data');
    }

    /** @param array<string, mixed> $extra @return array<string, mixed> */
    private function pay(string $amount, string $method = 'cash', array $extra = []): array
    {
        return $this->postJson('/api/v1/customer-payments', $extra + ['customer_id' => $this->rahim->id, 'branch_id' => $this->branchId, 'amount' => $amount, 'method' => $method], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertCreated()->json('data');
    }

    private function void(string $paymentId, string $reason = 'Wrong customer'): TestResponse
    {
        return $this->postJson("/api/v1/customer-payments/{$paymentId}/void", ['reason' => $reason]);
    }

    private function due(?string $customerId = null): string
    {
        $customerId ??= $this->rahim->id;
        $due = $this->getJson("/api/v1/sales/customer-balances?customer_ids[]={$customerId}")->assertOk()->json("data.{$customerId}");
        // The customer list shows the same due.
        $this->assertSame($due, $this->getJson("/api/v1/customers?ids[]={$customerId}")->assertOk()->json('data.0.figures.due'));

        return $due;
    }

    private function drawer(User $user): string
    {
        $session = $this->openSession($user, $this->branchId);

        return $this->getJson("/api/v1/register-sessions/{$session->id}")->assertOk()->json('data.cash.expected');
    }

    public function test_a_money_receipt_keeps_the_due_before_and_after_it(): void
    {
        $this->inTenant($this->org, fn () => $this->org->forceFill(['settings' => ['receipt_language' => 'bn']])->save());
        $this->sell('5', '100'); // owes 50 + 400

        $payment = $this->pay('150', 'mobile_banking', ['wallet' => 'bkash', 'reference' => 'TRX9']);
        $this->assertSame(['450.00', '150.00', '300.00'], [$payment['balance_before'], $payment['amount'], $payment['balance_after']]);
        $this->assertSame('bn', $payment['receipt']['language']);
        $this->assertSame($this->org->name, $payment['receipt']['organization_name']);
        $this->assertSame($this->branchId, $payment['receipt']['branch']['id']);
        $this->assertNull($payment['voided_at']);

        // Later documents change nothing on a reprint.
        $this->pay('100');
        $this->sell('1');
        $this->getJson("/api/v1/customer-payments/{$payment['id']}")->assertOk()
            ->assertJsonPath('data.balance_before', '450.00')
            ->assertJsonPath('data.balance_after', '300.00')
            ->assertJsonPath('data.receipt.language', 'bn');

        // A payment from before CT2 has no snapshot.
        $old = $this->inTenant($this->org, fn () => CustomerPayment::query()->create([
            'branch_id' => $this->branchId, 'customer_id' => $this->rahim->id, 'number' => 'RCP-OLD', 'currency' => 'BDT', 'amount' => '1', 'method' => 'cash', 'created_at' => now(),
        ])->id);
        $this->getJson("/api/v1/customer-payments/{$old}")->assertOk()->assertJsonPath('data.balance_before', null)->assertJsonPath('data.balance_after', null);
    }

    public function test_a_memo_keeps_the_previous_due_and_the_public_receipt_hides_it(): void
    {
        $first = $this->sell('2');
        $this->assertSame(['50.00', '200.00'], [$first['balance_before'], $first['due_total']]);
        $paidInFull = $this->sell('1', '100');
        $this->assertSame(['250.00', '0.00'], [$paidInFull['balance_before'], $paidInFull['due_total']]);

        $this->pay('250');
        $this->getJson("/api/v1/sales/{$paidInFull['id']}")->assertOk()->assertJsonPath('data.balance_before', '250.00');

        $walkIn = $this->checkout($this->cart($this->store, [[$this->rice, '1']], [['cash', '100']]))->assertCreated()->json('data');
        $this->assertNull($walkIn['balance_before']);

        $public = $this->inTenant($this->org, fn () => app(PublicReceiptPresenter::class)->present(Sale::query()->findOrFail($first['id'])));
        $this->assertStringNotContainsString('balance_before', (string) json_encode($public));
    }

    public function test_voiding_puts_the_drawer_the_due_the_statement_and_the_reports_back(): void
    {
        $this->sell('5', '100');
        $this->assertSame('100.00', $this->drawer($this->admin));
        $wrong = $this->pay('150');
        $right = $this->pay('50', 'card');
        $this->assertSame('250.00', $this->due());
        $this->assertSame('250.00', $this->drawer($this->admin));

        $this->travelTo('2027-03-02 06:00:00');
        $this->void($wrong['id'])->assertOk()
            ->assertJsonPath('data.void_reason', 'Wrong customer')
            ->assertJsonPath('data.voided_by.id', $this->admin->id)
            ->assertJsonPath('data.balance_before', '450.00');

        $this->assertSame('400.00', $this->due());
        $this->assertSame('100.00', $this->drawer($this->admin));
        $entry = Payment::query()->where('source_type', 'customer_payment_void')->sole();
        $this->assertSame(['out', 'cash', '150.00', $this->rahim->id, $wrong['number']], [$entry->direction->value, $entry->method->value, $entry->amount, $entry->customer_id, $entry->source_number]);

        // The payment stays where it was; the void is a line of its own day.
        $statement = $this->getJson("/api/v1/customers/{$this->rahim->id}/statement")->assertOk()->json('data');
        $this->assertSame(['sale', 'sale_payment', 'payment', 'payment', 'payment_void'], array_column($statement['entries'], 'type'));
        $this->assertSame(['2027-03-02', '150.00', '400.00'], [$statement['entries'][4]['date'], $statement['entries'][4]['amount'], $statement['entries'][4]['balance']]);
        $this->assertSame('400.00', $statement['closing_balance']);
        $this->getJson("/api/v1/customers/{$this->rahim->id}/statement?from=2027-03-02")->assertJsonPath('data.opening_balance', '250.00')->assertJsonPath('data.closing_balance', '400.00');

        $this->getJson("/api/v1/customer-payments?customer_id={$this->rahim->id}&sort=created_at")->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.void_reason', 'Wrong customer')
            ->assertJsonPath('data.1.id', $right['id'])->assertJsonPath('data.1.voided_at', null);
        $events = collect($this->getJson("/api/v1/customers/{$this->rahim->id}/timeline")->assertOk()->json('data.events'))->where('type', 'payment')->keyBy('id');
        $this->assertSame(['voided', null], [$events[$wrong['id']]['status'], $events[$right['id']]['status']]);

        $dues = $this->getJson('/api/v1/reports/customer_dues')->assertOk()->json('data.0');
        $this->assertSame(['400.00', '2027-03-01'], [$dues['outstanding'], $dues['last_payment_on']]);
        $collected = collect($this->getJson('/api/v1/reports/payment_collections?date_from=2027-03-01&date_to=2027-03-02&group_by=source&channel=pos')->assertOk()->json('data'))->keyBy('group_key');
        $this->assertSame(['200.00', '150.00', '50.00'], [$collected['customer_payment']['collected'], $collected['customer_payment']['refunded'], $collected['customer_payment']['net']]);

        $audit = $this->inTenant($this->org, fn () => AuditLog::query()->where('action', 'customer_payment.voided')->sole());
        $this->assertEquals(['number' => $wrong['number'], 'amount' => '150.00', 'method' => 'cash', 'reason' => 'Wrong customer'], $audit->new_values);

        $this->void($wrong['id'], 'Again')->assertStatus(422)->assertJsonPath('error.code', 'ALREADY_VOIDED');
        $this->assertSame(1, Payment::query()->where('source_type', 'customer_payment_void')->count());
        // The due is open again and can be paid.
        $this->pay('400', 'card');
        $this->assertSame('0.00', $this->due());
    }

    public function test_a_void_makes_the_debt_overdue_again(): void
    {
        $sale = $this->sell('2');
        $payment = $this->pay('250', 'card'); // opening 50 + the invoice
        $this->travelTo(now()->parse($sale['due_date'])->addDays(2));
        $overdue = fn () => $this->inTenant($this->org, fn () => app(CustomerOverdue::class)->of([$this->rahim->id])[$this->rahim->id]);
        $this->assertSame(['overdue' => '0.00', 'pay_by' => null], $overdue());

        $this->void($payment['id'])->assertOk();
        $this->assertSame(['overdue' => '200.00', 'pay_by' => $sale['due_date']], $overdue());
        $this->getJson("/api/v1/customers?ids[]={$this->rahim->id}")->assertJsonPath('data.0.figures.overdue', '200.00');
    }

    public function test_a_void_reverses_the_journal_once(): void
    {
        $this->postFrom($this->org);
        $payment = $this->pay('30', 'mobile_banking', ['wallet' => 'bkash']);
        $this->travelTo('2027-03-02 06:00:00');
        $this->void($payment['id'])->assertOk();

        $posted = $this->journalLines('customer_payment', $payment['id'], branchId: $this->branchId);
        $reversed = $this->journalLines('customer_payment_void', $payment['id'], 'reversal', $this->branchId);
        $swap = fn (string $line) => str_starts_with($line, 'dr ') ? 'cr '.substr($line, 3) : 'dr '.substr($line, 3);
        $this->assertEqualsCanonicalizing(array_map($swap, $posted), $reversed);
        $journal = $this->journal('customer_payment_void', $payment['id'], 'reversal');
        $this->assertSame($this->journal('customer_payment', $payment['id'])->id, $journal->reverses_journal_id);
        $this->assertSame('2027-03-02', substr((string) $journal->date, 0, 10));

        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(1, $this->journalCount('customer_payment_void', $payment['id']));
        $this->assertSame('0.00', $this->books($this->org)['balances']['receivables']);
    }

    /** The posting window starts with the organization's day (Dhaka), not with UTC's. */
    public function test_a_void_missed_by_its_job_is_found_by_the_scheduled_posting(): void
    {
        $this->travelTo('2027-02-28 19:00:00'); // 1 March 01:00 in Dhaka
        $this->postFrom($this->org, '2028-01-01'); // nothing is posted yet
        $payment = $this->pay('30', 'card');
        $this->travelTo('2027-03-01 08:00:00');
        $this->void($payment['id'])->assertOk();
        $this->assertSame(0, $this->journalCount('customer_payment_void', $payment['id']));

        $this->postFrom($this->org, '2027-03-01');
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame([1, 1], [$this->journalCount('customer_payment', $payment['id']), $this->journalCount('customer_payment_void', $payment['id'])]);
    }

    public function test_a_cash_void_needs_a_drawer_with_enough_cash_and_changes_nothing_otherwise(): void
    {
        $this->openSession($this->admin, $this->branchId);
        $payment = $this->pay('50');
        $manager = $this->createUserWithRole($this->org, SystemRole::BranchManager, [$this->branchId]);
        $this->actingAsUser($manager);

        $this->void($payment['id'])->assertStatus(422)->assertJsonPath('error.code', 'CASH_SESSION_REQUIRED');
        $this->openSession($manager, $this->branchId, '20.00');
        $this->void($payment['id'])->assertStatus(422)->assertJsonPath('error.code', 'INSUFFICIENT_CASH');
        $this->assertSame('0.00', $this->due());
        $this->assertNull($this->inTenant($this->org, fn () => CustomerPayment::query()->findOrFail($payment['id'])->voided_at));
        $this->assertSame(0, Payment::query()->where('source_type', 'customer_payment_void')->count());

        // The cash is in the admin's drawer.
        $this->actingAsUser($this->admin);
        $this->void($payment['id'])->assertOk();
        $this->assertSame('0.00', $this->drawer($this->admin));
    }

    public function test_who_may_void_and_see_a_payment(): void
    {
        $payment = $this->pay('50', 'card');
        $this->void($payment['id'], '')->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['reason']]]);
        $this->void($payment['id'], str_repeat('x', 256))->assertStatus(422);

        $this->actingAsUser($this->createUserWithRole($this->org, SystemRole::Cashier, [$this->branchId]));
        $this->void($payment['id'])->assertForbidden();

        $north = $this->createBranch($this->org, 'NORTH');
        $this->actingAsUser($this->createUserWithRole($this->org, SystemRole::BranchManager, [$north->id]));
        $this->void($payment['id'])->assertNotFound();
        $this->getJson("/api/v1/customer-payments/{$payment['id']}")->assertNotFound();

        ['admin' => $stranger] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($stranger);
        $this->void($payment['id'])->assertNotFound();
        $this->getJson("/api/v1/customer-payments/{$payment['id']}")->assertNotFound();

        $this->actingAsUser($this->createUserWithRole($this->org, SystemRole::Accountant, [$this->branchId]));
        $this->getJson("/api/v1/customer-payments/{$payment['id']}")->assertOk();
        $this->void($payment['id'])->assertOk();
    }

    public function test_a_voided_payment_moves_with_a_merge_and_can_be_voided_after_one(): void
    {
        $double = $this->customer($this->org, 'Rahim again', creditLimit: '5000', openingBalance: '100');
        $voided = $this->pay('40', 'card', ['customer_id' => $double->id]);
        $valid = $this->pay('10', 'card', ['customer_id' => $double->id]);
        $this->void($voided['id'])->assertOk();

        $this->postJson("/api/v1/customers/{$this->rahim->id}/merge", ['from' => $double->id])->assertOk();
        $this->assertSame('140.00', $this->due()); // 50 + 100 − 10
        $this->void($valid['id'])->assertOk()->assertJsonPath('data.customer.id', $this->rahim->id);
        $this->assertSame('150.00', $this->due());
    }

    /** The database itself allows one void and nothing else, whoever writes to it. */
    public function test_a_payment_row_only_ever_changes_by_one_void(): void
    {
        $payment = $this->pay('50', 'card');
        $refused = function (array $values) use ($payment) {
            try {
                DB::transaction(fn () => DB::table('customer_payments')->where('id', $payment['id'])->update($values));
                $this->fail('accepted: '.json_encode($values));
            } catch (QueryException $e) {
                $this->assertMatchesRegularExpression('/append-only|customer_payments_void_check/', $e->getMessage());
            }
        };
        $refused(['amount' => '5']);
        $refused(['balance_before' => '5']);
        $refused(['void_reason' => 'no date']);
        $refused(['voided_at' => now()]);
        $refused(['voided_at' => now(), 'void_reason' => 'x', 'amount' => '5']);

        $this->void($payment['id'])->assertOk();
        $refused(['voided_at' => null, 'voided_by' => null, 'void_reason' => null]);
        $refused(['void_reason' => 'another']);
        try {
            DB::transaction(fn () => DB::table('customer_payments')->where('id', $payment['id'])->delete());
            $this->fail('deleted');
        } catch (QueryException $e) {
            $this->assertStringContainsString('append-only', $e->getMessage());
        }

        $this->expectException(LogicException::class);
        $this->inTenant($this->org, fn () => CustomerPayment::query()->findOrFail($payment['id'])->update(['amount' => '5']));
    }
}
