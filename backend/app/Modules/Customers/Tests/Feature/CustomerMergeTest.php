<?php

namespace App\Modules\Customers\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Customers\Application\Contracts\CustomerMergeStep;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

/**
 * CU1c: finding duplicate customers and merging one into another.
 */
class CustomerMergeTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    private Organization $org;

    private User $admin;

    private string $branchId;

    private string $storeId;

    private ProductVariant $juice;

    /** The one that is kept: 100 opening balance, no contact details. */
    private Customer $keep;

    /** The duplicate: 250 opening balance, phone, e-mail, address. */
    private Customer $double;

    protected function setUp(): void
    {
        parent::setUp();
        ['admin' => $this->admin, 'organization' => $this->org, 'branch' => $branch] = $this->provisionTenant('Alpha');
        $this->branchId = $branch->id;
        $this->actingAsUser($this->admin);
        $this->storeId = $this->mainStoreId($this->org);
        $this->juice = $this->sellable($this->org, 'Mango Juice', '15.00');
        $this->stockUp($this->storeId, $this->juice, '20');
        $this->keep = $this->customer($this->org, 'Rahim Uddin', '1000', null, '100');
        $this->double = $this->customer($this->org, 'Rahim', '500', null, '250');
        $this->change($this->keep, ['phone' => null, 'email' => null, 'address' => null, 'notes' => 'Pays on Fridays']);
        $this->change($this->double, ['phone' => '01711000000', 'email' => 'rahim@example.test', 'address' => 'Mirpur 10', 'notes' => 'Likes juice']);
    }

    /** @param array<string, mixed> $values */
    private function change(Customer $customer, array $values): void
    {
        $this->inTenant($this->org, fn () => $customer->forceFill($values)->save());
    }

    private function merge(Customer $into, Customer $from): TestResponse
    {
        return $this->postJson("/api/v1/customers/{$into->id}/merge", ['from' => $from->id]);
    }

    private function sell(Customer $customer, string $quantity, string $paid): string
    {
        return $this->checkout($this->cart($this->storeId, [[$this->juice, $quantity]], [['cash', $paid]], ['customer_id' => $customer->id]))->assertCreated()->json('data.id');
    }

    /** @param array<string, mixed> $values */
    private function account(Customer $customer, array $values = []): string
    {
        $id = (string) Str::uuid7();
        DB::table('customer_accounts')->insert($values + ['id' => $id, 'organization_id' => $customer->organization_id, 'customer_id' => $customer->id, 'status' => 'active', 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    /** @param list<string> $permissions */
    private function actAs(array $permissions): void
    {
        $role = $this->inTenant($this->org, function () use ($permissions) {
            $model = Role::query()->create(['name' => 'Role '.Str::random(6)]);
            $model->permissions()->sync($permissions);

            return $model;
        });
        $this->actingAsUser($this->createUserWithRole($this->org, $role, [$this->branchId]));
    }

    public function test_every_table_with_a_customer_has_a_merge_step(): void
    {
        $covered = [];
        foreach ($this->app->tagged(CustomerMergeStep::TAG) as $step) {
            array_push($covered, ...$step->tables());
        }
        $referencing = array_column(DB::select("SELECT DISTINCT conrelid::regclass::text AS name FROM pg_constraint WHERE contype = 'f' AND confrelid = 'customers'::regclass AND conrelid <> 'customers'::regclass"), 'name');
        sort($referencing);

        $this->assertSame([], array_values(array_diff($referencing, $covered)), 'These tables name a customer but no CustomerMergeStep moves their rows (MoveCustomerRows::register in the module\'s service provider).');
        $this->assertSame(array_unique($covered), $covered, 'A table has two merge steps.');
    }

    public function test_money_points_and_history_move_to_the_kept_customer(): void
    {
        $this->sell($this->keep, '1', '15');
        $saleId = $this->sell($this->double, '2', '10'); // 20 due
        $this->postJson('/api/v1/customer-payments', ['customer_id' => $this->double->id, 'branch_id' => $this->branchId, 'amount' => '5', 'method' => 'cash'], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
        foreach ([[$this->keep, '30', 7], [$this->double, '50', 20]] as [$customer, $credit, $points]) {
            $this->postJson("/api/v1/customers/{$customer->id}/store-credit/adjustments", ['amount' => $credit, 'reason' => 'Goodwill'], ['Idempotency-Key' => (string) Str::uuid()])->assertSuccessful();
            $this->postJson("/api/v1/loyalty/customers/{$customer->id}/adjust", ['points' => $points, 'notes' => 'Gift'])->assertCreated();
        }
        $this->postJson("/api/v1/customers/{$this->double->id}/notes", ['body' => 'Ask for Karim'])->assertCreated();
        $journalLines = DB::table('journal_lines')->orderBy('id')->get()->toArray();
        $payments = DB::table('payments')->orderBy('id')->get()->map(fn ($p) => array_diff_key((array) $p, ['customer_id' => 1]))->all();

        $preview = $this->getJson("/api/v1/customers/{$this->keep->id}/merge-preview?from={$this->double->id}")->assertOk()
            ->assertJsonPath('data.into.figures.due', '100.00')
            ->assertJsonPath('data.from.figures.due', '265.00')->json('data.moves');
        $moves = array_column($preview, 'count', 'table');
        $this->assertSame([1, 1, 1, 1, 1], [$moves['sales'], $moves['customer_payments'], $moves['store_credit_entries'], $moves['loyalty_transactions'], $moves['customer_notes']]);
        $this->assertArrayNotHasKey('orders', $moves);

        $this->merge($this->keep, $this->double)->assertOk()
            ->assertJsonPath('data.id', $this->keep->id)
            ->assertJsonPath('data.name', 'Rahim Uddin')
            ->assertJsonPath('data.phone', '01711000000')
            ->assertJsonPath('data.email', 'rahim@example.test')
            ->assertJsonPath('data.address', 'Mirpur 10')
            ->assertJsonPath('data.notes', "Pays on Fridays\n\nLikes juice")
            ->assertJsonPath('data.credit_limit', '1000.00')
            ->assertJsonPath('data.opening_balance', '350.00')
            ->assertJsonPath('data.figures.due', '365.00') // 100 + 265
            ->assertJsonPath('data.figures.orders_count', 2)
            ->assertJsonPath('data.store_credit_balance', '80.00');
        $this->getJson("/api/v1/loyalty/customers/{$this->keep->id}")->assertOk()->assertJsonPath('data.balance', 27);
        $this->assertSame(0, DB::table('loyalty_accounts')->where('customer_id', $this->double->id)->count());

        // The books and the money are what they were; only the customer's name on the documents changed.
        $this->assertEquals($journalLines, DB::table('journal_lines')->orderBy('id')->get()->toArray());
        $this->assertSame($payments, DB::table('payments')->orderBy('id')->get()->map(fn ($p) => array_diff_key((array) $p, ['customer_id' => 1]))->all());
        $dues = collect($this->getJson('/api/v1/reports/customer_dues')->assertOk()->json('data'));
        $this->assertSame([[$this->keep->id, '365.00']], $dues->map(fn ($r) => [$r['customer_id'], $r['outstanding']])->all());

        // The duplicate is empty, archived and says where it went.
        $this->getJson("/api/v1/customers/{$this->double->id}")->assertOk()
            ->assertJsonPath('data.merged_into.id', $this->keep->id)
            ->assertJsonPath('data.figures.due', '0.00')
            ->assertJsonPath('data.store_credit_balance', '0.00');
        $this->postJson("/api/v1/customers/{$this->double->id}/restore")->assertStatus(422)->assertJsonPath('error.code', 'CUSTOMER_MERGED');
        $this->merge($this->keep, $this->double)->assertStatus(422)->assertJsonPath('error.code', 'CUSTOMER_MERGED');

        // The timeline has both histories and the merge itself.
        $events = collect($this->getJson("/api/v1/customers/{$this->keep->id}/timeline")->assertOk()->json('data.events'));
        $this->assertSame(2, $events->where('type', 'sale')->count());
        $merged = $events->firstWhere('type', 'merged');
        $this->assertSame([$this->double->code, 'Rahim · 01711000000 · rahim@example.test', $this->admin->id], [$merged['number'], $merged['text'], $merged['actor']['id']]);

        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'customer.merged')->sole();
        $this->assertSame($this->keep->id, $audit->subject_id);
        $this->assertSame(1, $audit->new_values['moved']['sales']);
        $this->assertSame('250.00', $audit->new_values['merged_customer']['opening_balance']);

        // A return of the moved sale credits the kept customer.
        $this->assertSame($this->keep->id, DB::table('sales')->where('id', $saleId)->value('customer_id'));
    }

    public function test_append_only_rows_only_follow_a_recorded_merge(): void
    {
        $this->sell($this->double, '1', '15');
        $change = fn (array $values) => DB::transaction(fn () => DB::table('payments')->where('customer_id', $this->double->id)->update($values));
        foreach ([['customer_id' => $this->keep->id], ['customer_id' => null], ['amount' => '1']] as $values) {
            try {
                $change($values);
                $this->fail('payments accepted a change');
            } catch (QueryException $e) {
                $this->assertStringContainsString('append-only', $e->getMessage());
            }
        }

        $this->merge($this->keep, $this->double)->assertOk();
        $this->expectExceptionMessage('append-only');
        DB::table('payments')->where('customer_id', $this->keep->id)->update(['customer_id' => $this->double->id]);
    }

    public function test_a_chain_of_merges_points_at_the_last_customer(): void
    {
        $third = $this->customer($this->org, 'Rahim U.');
        $this->merge($this->double, $third)->assertOk();
        $this->merge($this->keep, $this->double)->assertOk();
        $this->getJson("/api/v1/customers/{$third->id}")->assertOk()->assertJsonPath('data.merged_into.id', $this->keep->id);
    }

    public function test_no_store_credit_or_points_are_put_on_a_merged_customer(): void
    {
        $this->merge($this->keep, $this->double)->assertOk();
        $this->postJson("/api/v1/customers/{$this->double->id}/store-credit/adjustments", ['amount' => '50', 'reason' => 'Gift'], ['Idempotency-Key' => (string) Str::uuid7()])
            ->assertStatus(422)->assertJsonPath('error.code', 'CUSTOMER_MERGED');
        $this->postJson("/api/v1/loyalty/customers/{$this->double->id}/adjust", ['points' => 5, 'notes' => 'Gift'])
            ->assertStatus(422)->assertJsonPath('error.code', 'CUSTOMER_MERGED');
        $this->assertSame([0, 0], [DB::table('store_credit_entries')->where('customer_id', $this->double->id)->count(), DB::table('loyalty_transactions')->where('customer_id', $this->double->id)->count()]);
    }

    public function test_a_failing_step_leaves_everything_as_it_was(): void
    {
        $this->sell($this->double, '1', '15');
        $this->app->bind('failing-step', fn () => new class implements CustomerMergeStep
        {
            public function tables(): array
            {
                return [];
            }

            public function counts(string $fromId): array
            {
                return [];
            }

            public function lock(array $customerIds): void {}

            public function merge(string $fromId, string $intoId): void
            {
                throw new RuntimeException('no');
            }
        });
        $this->app->tag(['failing-step'], CustomerMergeStep::TAG);

        $this->merge($this->keep, $this->double)->assertStatus(500);
        $this->assertSame(1, DB::table('sales')->where('customer_id', $this->double->id)->count());
        $this->assertNull(DB::table('customers')->where('id', $this->double->id)->value('deleted_at'));
        $this->assertSame('100.00', DB::table('customers')->where('id', $this->keep->id)->value('opening_balance'));
        $this->assertSame(0, AuditLog::query()->withoutGlobalScopes()->where('action', 'like', 'customer.merged%')->count());
    }

    /**
     * @return array<string, array{0: ?array<string, mixed>, 1: ?array<string, mixed>, 2: ?array<string, mixed>}>
     */
    public static function logins(): array
    {
        $verified = '2026-01-01 00:00:00+00';

        return [
            'only the duplicate signs in' => [null, ['email' => 'a@x.test', 'password' => 'secret-a'], ['email' => 'a@x.test', 'password' => 'secret-a']],
            'only the kept one signs in' => [['email' => 'a@x.test', 'password' => 'secret-a'], null, ['email' => 'a@x.test', 'password' => 'secret-a']],
            'e-mail joins a phone account' => [
                ['phone' => '01711000000', 'phone_verified_at' => $verified],
                ['email' => 'a@x.test', 'password' => 'secret-a'],
                ['phone' => '01711000000', 'email' => 'a@x.test', 'password' => 'secret-a'],
            ],
            'a proven phone joins an e-mail account' => [
                ['email' => 'a@x.test', 'password' => 'secret-a', 'phone' => '01711000009'],
                ['phone' => '01711000000', 'phone_verified_at' => $verified],
                ['email' => 'a@x.test', 'password' => 'secret-a', 'phone' => '01711000000'],
            ],
            'the kept e-mail and password win' => [
                ['email' => 'a@x.test', 'password' => 'secret-a'],
                ['email' => 'b@x.test', 'password' => 'secret-b'],
                ['email' => 'a@x.test', 'password' => 'secret-a'],
            ],
        ];
    }

    /**
     * @param  ?array<string, mixed>  $kept
     * @param  ?array<string, mixed>  $duplicate
     * @param  array<string, mixed>  $expected
     */
    #[DataProvider('logins')]
    public function test_the_customer_keeps_one_online_login(?array $kept, ?array $duplicate, array $expected): void
    {
        $hash = fn (array $a) => isset($a['password']) ? ['password' => Hash::make($a['password'])] + $a : $a;
        if ($kept !== null) {
            $this->account($this->keep, $hash($kept));
        }
        $other = $duplicate === null ? null : $this->account($this->double, $hash($duplicate));

        $this->merge($this->keep, $this->double)->assertOk();

        $account = DB::table('customer_accounts')->where('customer_id', $this->keep->id)->sole();
        $this->assertSame('active', $account->status);
        $this->assertSame($expected['email'] ?? null, $account->email);
        $this->assertSame($expected['phone'] ?? null, $account->phone);
        $this->assertTrue(Hash::check($expected['password'], $account->password));
        if ($kept !== null && $other !== null) {
            $this->assertSame('disabled', DB::table('customer_accounts')->where('id', $other)->value('status'));
        }
    }

    public function test_lists_addresses_and_reviews_join_without_doubles(): void
    {
        $tea = $this->sellable($this->org, 'Green Tea', '40.00');
        $item = fn (string $table, string $key, array $values) => DB::table($table)->insert(['id' => (string) Str::uuid7(), 'created_at' => now()] + $values + [$key => null]);
        foreach ([[$this->keep, [$this->juice]], [$this->double, [$this->juice, $tea]]] as [$customer, $variants]) {
            $base = ['organization_id' => $this->org->id, 'customer_id' => $customer->id, 'created_at' => now(), 'updated_at' => now()];
            DB::table('carts')->insert(['id' => $cart = (string) Str::uuid7()] + $base);
            DB::table('wishlists')->insert(['id' => $wishlist = (string) Str::uuid7()] + $base);
            DB::table('customer_addresses')->insert(['id' => (string) Str::uuid7(), 'recipient_name' => $customer->name, 'phone' => '01711000000', 'area' => 'Mirpur', 'address_line' => 'House 1',
                'division_id' => DB::table('geo_districts')->value('division_id'), 'district_id' => DB::table('geo_districts')->value('id'), 'is_default_shipping' => true] + $base);
            foreach ($variants as $variant) {
                $item('cart_items', 'cart_id', ['cart_id' => $cart, 'variant_id' => $variant->id, 'quantity' => '3']);
                $item('wishlist_items', 'wishlist_id', ['wishlist_id' => $wishlist, 'product_id' => $variant->product_id]);
                DB::table('reviews')->insert(['id' => (string) Str::uuid7(), 'product_id' => $variant->product_id, 'rating' => 5, 'body' => 'Good, fresh and cold.', 'status' => 'pending'] + $base);
            }
        }

        $this->merge($this->keep, $this->double)->assertOk();

        $cart = DB::table('carts')->where('customer_id', $this->keep->id)->sole();
        $this->assertEqualsCanonicalizing([$this->juice->id, $tea->id], DB::table('cart_items')->where('cart_id', $cart->id)->pluck('variant_id')->all());
        $this->assertSame('3.000', DB::table('cart_items')->where('cart_id', $cart->id)->where('variant_id', $this->juice->id)->value('quantity'));
        $wishlist = DB::table('wishlists')->where('customer_id', $this->keep->id)->sole();
        $this->assertSame(2, DB::table('wishlist_items')->where('wishlist_id', $wishlist->id)->count());
        $this->assertSame(0, DB::table('carts')->where('customer_id', $this->double->id)->count());
        $this->assertSame([2, 1], [DB::table('customer_addresses')->where('customer_id', $this->keep->id)->count(), DB::table('customer_addresses')->where('customer_id', $this->keep->id)->where('is_default_shipping', true)->count()]);
        $this->assertSame([2, 1], [DB::table('reviews')->where('customer_id', $this->keep->id)->count(), DB::table('reviews')->where('customer_id', $this->double->id)->count()]);
    }

    public function test_duplicates_are_found_by_phone_and_email_also_of_online_accounts(): void
    {
        // The usual case: a shop customer signs up online later; the number stays on the account only.
        $online = $this->customer($this->org, 'Rahim online');
        $this->account($online, ['email' => 'other@example.test', 'phone' => '01711000000']);
        $this->change($this->keep, ['email' => 'Rahim@Example.test']);
        $this->customer($this->org, 'Nobody else');
        // The same number in another organization, and on an archived customer, are no duplicates.
        ['admin' => $otherAdmin, 'organization' => $other] = $this->provisionTenant('Beta');
        $foreign = $this->customer($other, 'Rahim of Beta');
        $this->inTenant($other, fn () => $foreign->forceFill(['phone' => '01711000000', 'email' => 'rahim@example.test'])->save());
        $archived = $this->customer($this->org, 'Rahim archived');
        $this->change($archived, ['email' => 'rahim@example.test', 'deleted_at' => now()]);

        $groups = $this->getJson('/api/v1/customers/duplicates')->assertOk()->assertJsonPath('meta.pagination.total', 2)->json('data');
        $found = array_map(fn (array $g) => [array_column($g['matches'], 'value', 'type'), array_column($g['customers'], 'id'), $g['size']], $groups);
        $sorted = fn (string ...$ids) => collect($ids)->sort()->values()->all();
        $this->assertEqualsCanonicalizing([
            [['phone' => '01711000000'], $sorted($this->double->id, $online->id), 2],
            [['email' => 'rahim@example.test'], $sorted($this->keep->id, $this->double->id), 2],
        ], $found);
        $this->assertArrayHasKey('due', $groups[0]['customers'][0]['figures']);

        $this->getJson("/api/v1/customers/duplicates?customer_id={$online->id}")->assertOk()->assertJsonCount(1, 'data');
        $this->merge($this->double, $online)->assertOk();
        $this->merge($this->double, $this->keep)->assertOk();
        $this->getJson('/api/v1/customers/duplicates')->assertOk()->assertJsonPath('meta.pagination.total', 0);

        $this->actingAsUser($otherAdmin);
        $this->getJson('/api/v1/customers/duplicates')->assertOk()->assertJsonPath('meta.pagination.total', 0);
    }

    public function test_who_and_what_may_be_merged(): void
    {
        $this->merge($this->keep, $this->keep)->assertStatus(422)->assertJsonPath('error.code', 'CUSTOMER_MERGE_SAME');
        $archived = $this->customer($this->org, 'Old');
        $this->deleteJson("/api/v1/customers/{$archived->id}")->assertNoContent();
        $this->merge($this->keep, $archived)->assertStatus(422)->assertJsonPath('error.code', 'CUSTOMER_ARCHIVED');
        $this->merge($archived, $this->keep)->assertNotFound();
        $this->postJson("/api/v1/customers/{$this->keep->id}/merge", [])->assertStatus(422);

        ['organization' => $other] = $this->provisionTenant('Beta');
        $foreign = $this->customer($other, 'Of Beta');
        $this->merge($this->keep, $foreign)->assertNotFound();
        $this->merge($foreign, $this->keep)->assertNotFound();
        $this->getJson("/api/v1/customers/{$this->keep->id}/merge-preview?from={$foreign->id}")->assertNotFound();

        $this->actAs(['customers.view', 'customers.create']);
        $this->merge($this->keep, $this->double)->assertForbidden();
        $this->getJson("/api/v1/customers/{$this->keep->id}/merge-preview?from={$this->double->id}")->assertForbidden();
        $this->getJson('/api/v1/customers/duplicates')->assertForbidden();

        // customers.manage is enough, but money stays hidden without sales.view.
        $this->actAs(['customers.view', 'customers.manage']);
        $this->assertNull($this->getJson("/api/v1/customers/{$this->keep->id}/merge-preview?from={$this->double->id}")->assertOk()->json('data.from.figures'));
        $this->merge($this->keep, $this->double)->assertOk();
    }
}
