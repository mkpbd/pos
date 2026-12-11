<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * ACC3a: Settings → Account mapping — posting purposes pointed at accounts of the shop's own
 * choosing, organization-wide or per branch for money.
 */
class AccountMappingTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    private function account(string $code, string $name, string $type, bool $money = false): string
    {
        return $this->postJson('/api/v1/accounting/accounts', ['code' => $code, 'name' => $name, 'type' => $type] + ($money ? ['is_money' => true] : []))
            ->assertCreated()->json('data.id');
    }

    public function test_purposes_are_listed_and_mappings_are_validated_saved_and_audited(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);

        $list = $this->getJson('/api/v1/accounting/mappings')->assertOk()->json('data');
        $sales = collect($list['purposes'])->firstWhere('purpose', 'sales');
        $this->assertSame(['purpose' => 'sales', 'type' => 'income', 'money' => false, 'name' => null, 'is_active' => true, 'fallback' => null], array_diff_key($sales, ['default_account_id' => 1]));
        $this->assertNotNull($sales['default_account_id']);
        $this->assertTrue(collect($list['purposes'])->firstWhere('purpose', 'cash')['money']);
        $this->assertNull(collect($list['purposes'])->firstWhere('purpose', 'suspense'), 'technical accounts are not mappable');
        $this->assertSame([], $list['mappings']);

        $counter = $this->account('4011', 'Counter sales', 'income');
        $deposits = $this->account('1500', 'Deposits', 'asset');
        $bkash = $this->account('1031', 'bKash merchant', 'asset', money: true);
        ['admin' => $foreignAdmin] = $this->provisionTenant('Other Shop');
        $foreign = $this->actingAsUser($foreignAdmin)->postJson('/api/v1/accounting/accounts', ['code' => '4012', 'name' => 'Theirs', 'type' => 'income'])->json('data.id');
        $this->actingAsUser($admin);

        $this->putJson('/api/v1/accounting/mappings', ['mappings' => [
            ['purpose' => 'sales', 'account_id' => $deposits],                          // wrong type
            ['purpose' => 'cash', 'account_id' => $deposits],                           // not a money account
            ['purpose' => 'sales_returns', 'branch_id' => $branch->id, 'account_id' => $counter], // branch only for money
            ['purpose' => 'suspense', 'account_id' => $deposits],                       // not mappable
            ['purpose' => 'other_income', 'account_id' => $foreign],                    // another organization's account
            ['purpose' => 'expense_category:'.Str::uuid7(), 'account_id' => $counter], // no such category
        ]])->assertStatus(422)->assertJsonValidationErrors([
            'mappings.0.account_id', 'mappings.1.account_id', 'mappings.2.branch_id', 'mappings.3.purpose', 'mappings.4.account_id', 'mappings.5.purpose',
        ], 'error.details');
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => [
            ['purpose' => 'sales', 'account_id' => $counter], ['purpose' => 'sales', 'account_id' => $counter],
        ]])->assertStatus(422)->assertJsonValidationErrors(['mappings.1.purpose'], 'error.details');
        $this->assertSame(0, DB::table('account_mappings')->count());

        $saved = $this->putJson('/api/v1/accounting/mappings', ['mappings' => [
            ['purpose' => 'sales', 'branch_id' => null, 'account_id' => $counter],
            ['purpose' => 'mobile', 'branch_id' => $branch->id, 'account_id' => $bkash],
        ]])->assertOk()->json('data.mappings');
        $this->assertEqualsCanonicalizing([
            ['purpose' => 'sales', 'branch_id' => null, 'account_id' => $counter],
            ['purpose' => 'mobile', 'branch_id' => $branch->id, 'account_id' => $bkash],
        ], $saved);
        $audit = DB::table('audit_logs')->where('action', 'accounting.mappings_updated')->sole();
        $this->assertStringContainsString('sales → 4011', (string) $audit->new_values);

        // Saving the same set again records nothing; an empty list puts everything back.
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => $saved])->assertOk();
        $this->assertSame(1, DB::table('audit_logs')->where('action', 'accounting.mappings_updated')->count());
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => []])->assertOk()->assertJsonPath('data.mappings', []);
    }

    public function test_postings_use_the_mapped_accounts_and_branch_money_mappings_win(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $this->actingAsUser($admin);
        $counter = $this->account('4011', 'Counter sales', 'income');
        $drawer = $this->account('1011', 'Cash drawer (all branches)', 'asset', money: true);
        $branchDrawer = $this->account('1012', 'Cash drawer (main branch)', 'asset', money: true);
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => [
            ['purpose' => 'sales', 'account_id' => $counter],
            ['purpose' => 'cash', 'account_id' => $drawer],
            ['purpose' => 'cash', 'branch_id' => $branch->id, 'account_id' => $branchDrawer],
        ]])->assertOk();

        $syrup = $this->sellable($org, 'Syrup', '100.00');
        $store = $this->mainStoreId($org);
        $this->stockUp($store, $syrup, '5', '40.00');
        $sale = $this->checkout($this->cart($store, [[$syrup, '2']], [['card', '50'], ['cash', '150']]))->assertCreated()->json('data');

        // Card is not mapped (its system account); cash uses the branch's drawer; sales the counter account.
        $this->assertSame([
            'dr card 50.00',
            'dr 1012 150.00',
            'cr 4011 200.00',
            'dr cogs 80.00',
            'cr inventory 80.00',
        ], $this->journalLines('sale', $sale['id'], branchId: $branch->id));
    }

    public function test_a_mapped_account_stays_usable_until_it_is_unmapped(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $bkash = $this->account('1031', 'bKash merchant', 'asset', money: true);
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => [['purpose' => 'mobile', 'account_id' => $bkash]]])->assertOk();

        foreach ([['is_active' => false], ['is_money' => false], ['type' => 'expense']] as $change) {
            $this->patchJson("/api/v1/accounting/accounts/{$bkash}", $change)->assertStatus(422)->assertJsonPath('error.code', 'ACCOUNT_MAPPED');
        }
        $this->deleteJson("/api/v1/accounting/accounts/{$bkash}")->assertStatus(422)->assertJsonPath('error.code', 'ACCOUNT_MAPPED');
        $this->patchJson("/api/v1/accounting/accounts/{$bkash}", ['name' => 'bKash merchant 017'])->assertOk();

        $this->putJson('/api/v1/accounting/mappings', ['mappings' => []])->assertOk();
        $this->patchJson("/api/v1/accounting/accounts/{$bkash}", ['is_active' => false])->assertOk();
    }

    public function test_only_accounting_managers_with_every_branch_change_mappings(): void
    {
        ['organization' => $org, 'branch' => $branch] = $this->provisionTenant();

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]));
        $this->getJson('/api/v1/accounting/mappings')->assertForbidden();
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => []])->assertForbidden();

        // An accountant limited to one branch reads the mapping but cannot change it.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]));
        $this->getJson('/api/v1/accounting/mappings')->assertOk();
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => []])->assertForbidden();
    }
}
