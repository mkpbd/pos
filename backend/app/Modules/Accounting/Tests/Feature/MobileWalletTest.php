<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * WAL1: the cashier names the mobile wallet (bKash, Nagad…) of a mobile banking payment; each
 * wallet posts to its own money account once mapped (else to Mobile banking) and the register
 * summary, payments list and sales summary split mobile banking per wallet.
 */
class MobileWalletTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    private function account(string $code, string $name): string
    {
        return $this->postJson('/api/v1/accounting/accounts', ['code' => $code, 'name' => $name, 'type' => 'asset', 'is_money' => true])
            ->assertCreated()->json('data.id');
    }

    public function test_wallet_payments_post_to_their_mapped_accounts_and_split_the_reports(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $this->actingAsUser($admin);

        $list = $this->getJson('/api/v1/accounting/mappings')->assertOk()->json('data.purposes');
        $mobile = collect($list)->firstWhere('purpose', 'mobile');
        $this->assertSame(
            ['purpose' => 'mobile_bkash', 'type' => 'asset', 'money' => true, 'name' => null, 'is_active' => true, 'default_account_id' => $mobile['default_account_id'], 'fallback' => 'mobile'],
            collect($list)->firstWhere('purpose', 'mobile_bkash'),
            'a wallet posts to the Mobile banking account until it is mapped',
        );

        $bkash = $this->account('1031', 'bKash merchant');
        $nagad = $this->account('1032', 'Nagad merchant (main branch)');
        $deposits = $this->postJson('/api/v1/accounting/accounts', ['code' => '1500', 'name' => 'Deposits', 'type' => 'asset'])->json('data.id');
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => [['purpose' => 'mobile_rocket', 'account_id' => $deposits]]])
            ->assertStatus(422)->assertJsonValidationErrors(['mappings.0.account_id'], 'error.details');
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => [
            ['purpose' => 'mobile_bkash', 'account_id' => $bkash],
            ['purpose' => 'mobile_nagad', 'branch_id' => $branch->id, 'account_id' => $nagad],
        ]])->assertOk();

        $syrup = $this->sellable($org, 'Syrup', '100.00');
        $store = $this->mainStoreId($org);
        $this->stockUp($store, $syrup, '5', '40.00');

        // A wallet is for mobile banking only, and one of the known wallets.
        $this->checkout($this->cart($store, [[$syrup, '1']], [['cash', '100', ['wallet' => 'bkash']]]))
            ->assertStatus(422)->assertJsonValidationErrors(['payments.0.wallet'], 'error.details');
        $this->checkout($this->cart($store, [[$syrup, '1']], [['mobile_banking', '100', ['wallet' => 'paypal']]]))
            ->assertStatus(422)->assertJsonValidationErrors(['payments.0.wallet'], 'error.details');

        $sale = $this->checkout($this->cart($store, [[$syrup, '2']], [
            ['mobile_banking', '120', ['wallet' => 'bkash', 'reference' => 'BK123']],
            ['mobile_banking', '50', ['wallet' => 'nagad', 'reference' => 'NG456']],
            ['mobile_banking', '30'],
        ]))->assertCreated()->json('data');

        $this->assertSame([['bkash', 'bKash'], ['nagad', 'Nagad'], [null, null]], array_map(fn (array $p) => [$p['wallet'], $p['wallet_label']], $sale['payments']));
        $this->assertSame([
            'dr 1031 120.00',
            'dr 1032 50.00',
            'dr mobile 30.00',
            'cr sales 200.00',
            'dr cogs 80.00',
            'cr inventory 80.00',
        ], $this->journalLines('sale', $sale['id'], branchId: $branch->id));
        $this->assertContains('bKash', DB::table('journal_lines')->pluck('description')->all(), 'the line names the wallet');

        // Payments ledger, register summary and sales summary split mobile banking per wallet.
        $this->getJson('/api/v1/payments?wallet=bkash')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.wallet_label', 'bKash')->assertJsonPath('data.0.reference', 'BK123');
        $this->assertSame([
            ['wallet' => 'bkash', 'label' => 'bKash', 'in' => '120.00', 'out' => '0.00', 'net' => '120.00'],
            ['wallet' => 'nagad', 'label' => 'Nagad', 'in' => '50.00', 'out' => '0.00', 'net' => '50.00'],
            ['wallet' => null, 'label' => 'Mobile banking', 'in' => '30.00', 'out' => '0.00', 'net' => '30.00'],
        ], $this->getJson('/api/v1/register-sessions/current')->assertOk()->json('data.by_wallet'));
        $summary = $this->getJson('/api/v1/sales/summary')->assertOk()->json('data');
        $this->assertSame('200.00', collect($summary['payments'])->firstWhere('method', 'mobile_banking')['amount']);
        $this->assertSame(['120.00', '50.00', '0.00', '0.00'], array_column($summary['wallets'], 'amount'));

        // A Nagad refund leaves the branch's Nagad account.
        $return = $this->postJson('/api/v1/returns', [
            'sale_id' => $sale['id'],
            'lines' => [['sale_line_id' => $sale['lines'][0]['id'], 'quantity' => '1', 'restock' => true]],
            'refunds' => [['method' => 'mobile_banking', 'amount' => '100', 'wallet' => 'nagad', 'reference' => 'NG-R1']],
        ], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated()->assertJsonPath('data.refunds.0.wallet_label', 'Nagad')->json('data');
        $this->assertSame(['dr sales_returns 100.00', 'cr 1032 100.00', 'dr inventory 40.00', 'cr cogs 40.00'], $this->journalLines('sale_return', $return['id'], branchId: $branch->id));
        $this->assertSame('nagad', DB::table('payments')->where('direction', 'out')->value('wallet'));
    }

    public function test_cancellations_and_customer_payments_keep_the_wallet(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $this->actingAsUser($admin);
        $bkash = $this->account('1031', 'bKash merchant');
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => [['purpose' => 'mobile_bkash', 'account_id' => $bkash]]])->assertOk();

        $tv = $this->sellable($org, 'TV', '1000.00');
        $store = $this->mainStoreId($org);
        $customer = $this->customer($org, 'Rahim', '5000');
        $this->stockUp($store, $tv, '3', '600.00');

        $sale = $this->checkout($this->cart($store, [[$tv, '1']], [['mobile_banking', '1000', ['wallet' => 'bkash']]]))->assertCreated()->json('data');
        $this->postJson("/api/v1/sales/{$sale['id']}/cancel", ['reason' => 'Rung up by mistake'])->assertOk();
        $this->assertSame(['bkash', 'bkash'], DB::table('sale_payments')->where('sale_id', $sale['id'])->orderBy('created_at')->orderBy('kind')->pluck('wallet')->all());
        $this->assertSame(['cr 1031 1000.00', 'dr sales 1000.00', 'cr cogs 600.00', 'dr inventory 600.00'], $this->journalLines('sale_cancellation', $sale['id'], 'reversal', $branch->id));
        $this->assertSame(['in' => 'bkash', 'out' => 'bkash'], DB::table('payments')->pluck('wallet', 'direction')->all());

        // Customer payments: wallet only with mobile banking; it posts to the wallet's account.
        $this->checkout($this->cart($store, [[$tv, '1']], [['cash', '300']], ['customer_id' => $customer->id]))->assertCreated();
        $key = fn () => ['Idempotency-Key' => (string) Str::uuid()];
        $this->postJson('/api/v1/customer-payments', ['customer_id' => $customer->id, 'branch_id' => $branch->id, 'amount' => '500', 'method' => 'cash', 'wallet' => 'bkash'], $key())
            ->assertStatus(422)->assertJsonValidationErrors(['wallet'], 'error.details');
        $payment = $this->postJson('/api/v1/customer-payments', ['customer_id' => $customer->id, 'branch_id' => $branch->id, 'amount' => '500', 'method' => 'mobile_banking', 'wallet' => 'bkash', 'reference' => 'BK9'], $key())
            ->assertCreated()->assertJsonPath('data.wallet', 'bkash')->assertJsonPath('data.wallet_label', 'bKash')->json('data');
        $this->assertSame(['dr 1031 500.00', "cr receivables 500.00 customer:{$customer->id}"], $this->journalLines('customer_payment', $payment['id'], branchId: $branch->id));
    }

    public function test_an_unmapped_wallet_posts_to_mobile_banking_and_branch_mappings_of_mobile_still_apply(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $this->actingAsUser($admin);
        $branchMobile = $this->account('1033', 'Mobile wallets (main branch)');
        $this->putJson('/api/v1/accounting/mappings', ['mappings' => [['purpose' => 'mobile', 'branch_id' => $branch->id, 'account_id' => $branchMobile]]])->assertOk();

        $syrup = $this->sellable($org, 'Syrup', '100.00');
        $store = $this->mainStoreId($org);
        $this->stockUp($store, $syrup, '5', '40.00');
        $sale = $this->checkout($this->cart($store, [[$syrup, '1']], [['mobile_banking', '100', ['wallet' => 'rocket']]]))->assertCreated()->json('data');

        $this->assertSame(['dr 1033 100.00', 'cr sales 100.00', 'dr cogs 40.00', 'cr inventory 40.00'], $this->journalLines('sale', $sale['id'], branchId: $branch->id));
    }
}
