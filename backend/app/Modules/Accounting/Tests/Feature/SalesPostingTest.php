<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Accounting\Application\Posting\Rules\SaleRule;
use App\Modules\Accounting\Application\Services\AutomaticPosting;
use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Sales\Application\Actions\CompleteSale;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Database\Query\Builder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

/**
 * ACC1 §3: the journals of till sales, cancellations, returns and customer payments.
 */
class SalesPostingTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    public function test_a_sale_posts_its_tenders_due_revenue_vat_and_cost_once(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $syrup = $this->sellable($org, 'Syrup', '100.00', ['tax' => '10']);
        $store = $this->mainStoreId($org);
        $customer = $this->customer($org, 'Rahim', '1000');
        $this->actingAsUser($admin);
        $this->stockUp($store, $syrup, '5', '40.00');

        // 3 × 100 + 10 % VAT = 330: 100 by card, 150 cash, 80 due.
        $sale = $this->checkout($this->cart($store, [[$syrup, '3']], [['card', '100'], ['cash', '150']], ['customer_id' => $customer->id]))
            ->assertCreated()->assertJsonPath('data.due_total', '80.00')->json('data');

        $this->assertSame([
            'dr card 100.00',
            'dr cash 150.00',
            "dr receivables 80.00 customer:{$customer->id}",
            'cr sales 300.00',
            'cr vat_output 30.00',
            'dr cogs 120.00',
            'cr inventory 120.00',
        ], $this->journalLines('sale', $sale['id'], branchId: $branch->id));
        $journal = $this->journal('sale', $sale['id']);
        $this->assertSame($this->today(), substr((string) $journal->date, 0, 10));
        $this->assertSame($sale['number'], $journal->source_number);
        $this->assertSame($branch->id, $journal->branch_id);

        // Idempotent: queued again, posted again, re-run — still one journal.
        $this->inTenant($org, function () use ($org, $sale) {
            app(JournalPoster::class)->queue('sale', $sale['id']);
            app(AutomaticPosting::class)->post($org->id, 'sale', $sale['id']);
        });
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(1, $this->journalCount('sale', $sale['id']));
    }

    public function test_cash_is_posted_net_of_change(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->postFrom($org);
        $pen = $this->sellable($org, 'Pen', '50.00', ['cost' => '20.00']);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $pen, '10', '20.00');

        // Walk-in, no VAT: 2 × 50 = 100, 500 cash tendered → cash is 100 (change is not income).
        $sale = $this->checkout($this->cart($store, [[$pen, '2']], [['cash', '500']]))->assertCreated()->json('data');
        $this->assertSame(['dr cash 100.00', 'cr sales 100.00', 'dr cogs 40.00', 'cr inventory 40.00'], $this->journalLines('sale', $sale['id']));
    }

    public function test_store_credit_and_gift_cards_are_liabilities_spent(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->postFrom($org);
        $rice = $this->sellable($org, 'Rice', '100.00', ['cost' => '70.00']);
        $store = $this->mainStoreId($org);
        $rina = $this->customer($org, 'Rina');
        $this->actingAsUser($admin);
        $this->stockUp($store, $rice, '10', '70.00');
        $this->postJson("/api/v1/customers/{$rina->id}/store-credit/adjustments", ['amount' => '150', 'reason' => 'Opening credit'], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
        $code = $this->postJson('/api/v1/gift-cards/vouchers', ['amount' => '50', 'reason' => 'Raffle prize'], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertCreated()->json('data.gift_card.code');

        $payments = [['method' => 'store_credit', 'amount' => '120'], ['method' => 'gift_card', 'amount' => '50', 'reference' => $code], ['method' => 'cash', 'amount' => '30']];
        $sale = $this->checkout(['store_id' => $store, 'customer_id' => $rina->id, 'lines' => [['variant_id' => $rice->id, 'quantity' => '2']], 'payments' => $payments])
            ->assertCreated()->json('data');

        $this->assertSame([
            'dr cash 30.00',
            'dr gift_cards 50.00',
            "dr store_credit 120.00 customer:{$rina->id}",
            'cr sales 200.00',
            'dr cogs 140.00',
            'cr inventory 140.00',
        ], $this->journalLines('sale', $sale['id']));
    }

    public function test_a_cancellation_reverses_the_sale_journal_exactly(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $syrup = $this->sellable($org, 'Syrup', '100.00', ['tax' => '10']);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $syrup, '5', '40.00');
        $sale = $this->checkout($this->cart($store, [[$syrup, '1']], [['mobile_banking', '110']]))->assertCreated()->json('data');

        $this->postJson("/api/v1/sales/{$sale['id']}/cancel", ['reason' => 'Rung up by mistake'])->assertOk();

        $this->assertSame([
            'cr mobile 110.00', 'dr sales 100.00', 'dr vat_output 10.00', 'cr cogs 40.00', 'dr inventory 40.00',
        ], $this->journalLines('sale_cancellation', $sale['id'], 'reversal', $branch->id));
        $this->assertSame($this->journal('sale', $sale['id'])->id, $this->journal('sale_cancellation', $sale['id'], 'reversal')->reverses_journal_id);
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(1, $this->journalCount('sale_cancellation', $sale['id']));
    }

    public function test_a_rolled_back_sale_posts_nothing(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $pen = $this->sellable($org, 'Pen', '50.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $pen, '10', '20.00');
        $this->openSession($admin, $branch->id);
        $before = DB::table('journals')->count();

        try {
            $this->inTenant($org, fn () => DB::transaction(function () use ($admin, $store, $pen) {
                app(CompleteSale::class)($admin, $this->cart($store, [[$pen, '1']], [['cash', '50']]));

                throw new RuntimeException('the caller fails after the sale');
            }));
            $this->fail('The transaction should have been rolled back.');
        } catch (RuntimeException $e) {
            $this->assertSame('the caller fails after the sale', $e->getMessage());
        }

        $this->assertSame(0, DB::table('sales')->count());
        $this->assertSame($before, DB::table('journals')->count());
        $this->assertSame(0, DB::table('accounting_posting_failures')->count());
    }

    public function test_a_posting_failure_is_recorded_without_breaking_the_sale_and_accounting_post_catches_up(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->postFrom($org);
        $pen = $this->sellable($org, 'Pen', '50.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $pen, '10', '20.00');

        $rules = app(PostingRules::class);
        $rules->add(new class implements PostingRule
        {
            public function sourceType(): string
            {
                return 'sale';
            }

            public function build(string $organizationId, string $sourceId): ?JournalDraft
            {
                throw new RuntimeException('Ledger unavailable');
            }

            public function candidates(string $organizationId, string $fromDate): Builder
            {
                return DB::table('sales')->whereRaw('false')->select('id as source_id');
            }
        });

        $sale = $this->checkout($this->cart($store, [[$pen, '1']], [['cash', '50']]))->assertCreated()->json('data');
        $this->assertSame('completed', DB::table('sales')->where('id', $sale['id'])->value('status'));
        $this->assertNull($this->journal('sale', $sale['id']));
        $failure = DB::table('accounting_posting_failures')->where('source_type', 'sale')->where('source_id', $sale['id'])->first();
        $this->assertNotNull($failure);
        $this->assertSame('Ledger unavailable', $failure->error);

        // The hourly safety net posts it once the rule works again, and clears the failure.
        $rules->add(app(SaleRule::class));
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(['dr cash 50.00', 'cr sales 50.00', 'dr cogs 20.00', 'cr inventory 20.00'], $this->journalLines('sale', $sale['id']));
        $this->assertSame(0, DB::table('accounting_posting_failures')->count());
    }

    public function test_a_return_credits_the_due_refunds_the_rest_and_restocks_only_restocked_lines(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $syrup = $this->sellable($org, 'Syrup', '100.00', ['tax' => '10']);
        $cream = $this->sellable($org, 'Cream', '50.00');
        $store = $this->mainStoreId($org);
        $customer = $this->customer($org, 'Karim', '1000');
        $this->actingAsUser($admin);
        $this->stockUp($store, $syrup, '5', '40.00');
        $this->stockUp($store, $cream, '5', '20.00');

        // 2 × 100 + 10 % = 220, + 50 = 270: 200 cash, 70 due.
        $sale = $this->checkout($this->cart($store, [[$syrup, '2'], [$cream, '1']], [['cash', '200']], ['customer_id' => $customer->id]))
            ->assertCreated()->json('data');
        // One syrup back on the shelf (110, cost 40), the cream written off (50, cost 20): 160 = 70 credited + 90 refunded.
        $return = $this->postJson('/api/v1/returns', [
            'sale_id' => $sale['id'],
            'lines' => [
                ['sale_line_id' => $sale['lines'][0]['id'], 'quantity' => '1', 'restock' => true],
                ['sale_line_id' => $sale['lines'][1]['id'], 'quantity' => '1', 'restock' => false],
            ],
            'refunds' => [['method' => 'cash', 'amount' => '90']],
        ], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated()
            ->assertJsonPath('data.status', 'completed')
            ->assertJsonPath('data.credited_total', '70.00')
            ->json('data');

        $this->assertSame([
            'dr sales_returns 150.00',
            'dr vat_output 10.00',
            "cr receivables 70.00 customer:{$customer->id}",
            'cr cash 90.00',
            'dr inventory 40.00',
            'cr cogs 40.00',
        ], $this->journalLines('sale_return', $return['id'], branchId: $branch->id));
    }

    public function test_a_customer_payment_clears_receivables(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $tv = $this->sellable($org, 'TV', '1000.00');
        $store = $this->mainStoreId($org);
        $customer = $this->customer($org, 'Rahim', '5000');
        $this->actingAsUser($admin);
        $this->stockUp($store, $tv, '2', '600.00');
        $this->checkout($this->cart($store, [[$tv, '1']], [['cash', '300']], ['customer_id' => $customer->id]))->assertCreated();

        $payment = $this->postJson('/api/v1/customer-payments', ['customer_id' => $customer->id, 'branch_id' => $branch->id, 'amount' => '500', 'method' => 'bank_transfer', 'reference' => 'TRX-1'], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertCreated()->json('data');

        $this->assertSame(['dr bank 500.00', "cr receivables 500.00 customer:{$customer->id}"], $this->journalLines('customer_payment', $payment['id'], branchId: $branch->id));
        // Receivables in the books = what the customer still owes (700 − 500).
        $this->assertSame('200.00', $this->books($org)['balances']['receivables']);
        $this->getJson("/api/v1/sales/customer-balances?customer_ids[]={$customer->id}")->assertJsonPath("data.{$customer->id}", '200.00');
    }
}
