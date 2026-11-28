<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplyChain;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * ACC1 §3: a day of trading posted automatically — the trial balance is equal, the balance
 * sheet balances and the control accounts agree with the modules' own balances — and the
 * same day posted afterwards by `accounting:post` (backfill), idempotently.
 */
class PostingScenarioTest extends TestCase
{
    use BuildsSupplyChain, InteractsWithSales, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    public function test_a_day_of_trading_balances_the_books(): void
    {
        ['organization' => $org, 'documents' => $documents, 'customer' => $customer, 'suppliers' => $suppliers] = $this->tradingDay();

        $this->assertBooksBalance($org, $customer, $suppliers);
        foreach ($documents as [$type, $id, $kind]) {
            $this->assertSame(1, DB::table('journals')->where('source_type', $type)->where('source_id', $id)->where('kind', $kind)->count(), "{$type} posted once");
        }

        // Re-posting changes nothing.
        $count = DB::table('journals')->count();
        $this->artisan('accounting:post', ['--from' => '2020-01-01'])->assertSuccessful();
        $this->assertSame($count, DB::table('journals')->count());

        // Rules read only their own organization's documents.
        $rival = $this->provisionTenant('Rival Retail')['organization'];
        foreach (app(PostingRules::class)->all() as $type => $rule) {
            $this->assertSame(0, $rule->candidates($rival->id, '2020-01-01')->count(), "{$type} candidates of another organization");
        }
        foreach ($documents as [$type, $id]) {
            $this->assertNull(app(PostingRules::class)->get($type)->build($rival->id, $id), "{$type} built for another organization");
        }
    }

    public function test_accounting_post_backfills_documents_that_were_never_queued(): void
    {
        Queue::fake();
        ['organization' => $org, 'documents' => $documents, 'customer' => $customer, 'suppliers' => $suppliers] = $this->tradingDay();
        $this->assertSame(0, DB::table('journals')->count(), 'nothing posted while the queue is down');

        $this->artisan('accounting:post')->assertSuccessful();

        foreach ($documents as [$type, $id, $kind]) {
            $this->assertSame(1, DB::table('journals')->where('source_type', $type)->where('source_id', $id)->where('kind', $kind)->count(), "{$type} backfilled");
        }
        $this->assertBooksBalance($org, $customer, $suppliers);
        $count = DB::table('journals')->count();
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame($count, DB::table('journals')->count(), 'idempotent');
    }

    /**
     * Opening stock, a goods receipt with a landed charge, cash and credit sales, a return, a
     * customer payment, a supplier payment, an expense, a damage write-off and a cancellation.
     *
     * @return array{organization: Organization, customer: string, suppliers: list<string>, documents: list<array{0: string, 1: string, 2: string}>}
     */
    private function tradingDay(): array
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $syrup = $this->sellable($org, 'Syrup', '100.00', ['tax' => '15', 'cost' => '40.00']);
        $soap = $this->sellable($org, 'Soap', '35.00', ['cost' => '20.00']);
        $store = $this->mainStoreId($org);
        $customer = $this->customer($org, 'Rahim', '5000');
        $pran = $this->supplier($org, 'Pran');
        $forwarder = $this->supplier($org, 'Sea Freight Co');
        $this->actingAsUser($admin);
        $this->openSession($admin, $branch->id, '1000.00');
        $key = fn () => ['Idempotency-Key' => (string) Str::uuid()];
        $documents = [];

        $opening = $this->adjust($store, 'opening', ['variant_id' => $soap->id, 'quantity' => '30', 'unit_cost' => '20'])->json('data.id');
        $documents[] = ['stock_adjustment', $opening, 'post'];
        $receipt = $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'invoice_date' => $this->today(),
            'lines' => [['variant_id' => $syrup->id, 'quantity' => '12', 'unit_cost' => '41.37', 'tax_rate' => '15', 'discount_percent' => '2.5']],
            'charges' => [['type' => 'freight', 'amount' => '33.33', 'tax_amount' => '5', 'allocation' => 'quantity', 'charge_supplier_id' => $forwarder->id]],
        ])->assertCreated()->json('data');
        $documents[] = ['goods_receipt', $receipt['id'], 'post'];

        $cash = $this->checkout($this->cart($store, [[$syrup, '2'], [$soap, '3']], [['cash', '400']], ['invoice_discount' => ['type' => 'percent', 'value' => '7']]), openSession: false)
            ->assertCreated()->json('data');
        $credit = $this->checkout($this->cart($store, [[$syrup, '3', ['discount' => ['type' => 'amount', 'value' => '12.5']]], [$soap, '1']], [['card', '100'], ['mobile_banking', '50.25']], ['customer_id' => $customer->id]), openSession: false)
            ->assertCreated()->json('data');
        $mistake = $this->checkout($this->cart($store, [[$soap, '2']], [['cash', '70']]), openSession: false)->assertCreated()->json('data');
        $documents[] = ['sale', $cash['id'], 'post'];
        $documents[] = ['sale', $credit['id'], 'post'];
        $documents[] = ['sale', $mistake['id'], 'post'];

        $this->postJson("/api/v1/sales/{$mistake['id']}/cancel", ['reason' => 'Wrong customer'])->assertOk();
        $documents[] = ['sale_cancellation', $mistake['id'], 'reversal'];

        $preview = $this->postJson('/api/v1/returns/preview', ['sale_id' => $credit['id'], 'lines' => [['sale_line_id' => $credit['lines'][0]['id'], 'quantity' => '1']]])->assertOk()->json('data');
        $refunds = $preview['settlement']['refund_due'] === '0.00' ? [] : [['method' => 'cash', 'amount' => $preview['settlement']['refund_due']]];
        $return = $this->postJson('/api/v1/returns', [
            'sale_id' => $credit['id'], 'lines' => [['sale_line_id' => $credit['lines'][0]['id'], 'quantity' => '1']], 'refunds' => $refunds,
        ], $key())->assertCreated()->assertJsonPath('data.status', 'completed')->json('data');
        $documents[] = ['sale_return', $return['id'], 'post'];

        $payment = $this->postJson('/api/v1/customer-payments', ['customer_id' => $customer->id, 'branch_id' => $branch->id, 'amount' => '20', 'method' => 'cash'], $key())->assertCreated()->json('data');
        $documents[] = ['customer_payment', $payment['id'], 'post'];
        $supplierPayment = $this->postJson('/api/v1/purchasing/payments', ['supplier_id' => $pran->id, 'branch_id' => $branch->id, 'amount' => '250.75', 'method' => 'bank_transfer', 'paid_on' => $this->today()], $key())->assertCreated()->json('data');
        $documents[] = ['supplier_payment', $supplierPayment['id'], 'post'];

        $category = $this->postJson('/api/v1/expense-categories', ['type' => 'expense', 'name' => 'Electricity'])->assertCreated()->json('data.id');
        $expense = $this->postJson('/api/v1/expenses', ['type' => 'expense', 'branch_id' => $branch->id, 'expense_category_id' => $category, 'amount' => '1234.56', 'method' => 'mobile_banking', 'occurred_on' => $this->today()], $key())->assertCreated()->json('data');
        $documents[] = ['expense', $expense['id'], 'post'];

        $damage = $this->adjust($store, 'damage', ['variant_id' => $syrup->id, 'quantity' => '-1'])->json('data.id');
        $documents[] = ['stock_adjustment', $damage, 'post'];

        return ['organization' => $org, 'customer' => $customer->id, 'suppliers' => [$pran->id, $forwarder->id], 'documents' => $documents];
    }

    /**
     * @param  list<string>  $suppliers
     */
    private function assertBooksBalance(Organization $org, string $customer, array $suppliers): void
    {
        $books = $this->books($org);
        $this->assertSame($books['debit'], $books['credit'], 'the trial balance is equal');
        $this->assertNotSame('0.00', $books['debit']);
        $this->assertSame($books['assets'], $books['liabilities_and_equity'], 'assets = liabilities + equity + current profit');

        // The control accounts agree with the modules' own balances.
        $this->assertSame($this->getJson("/api/v1/sales/customer-balances?customer_ids[]={$customer}")->json("data.{$customer}"), $books['balances']['receivables']);
        $owed = '0.00';
        foreach ($suppliers as $supplier) {
            $owed = bcadd($owed, (string) $this->getJson("/api/v1/purchasing/supplier-balances?supplier_ids[]={$supplier}")->json("data.{$supplier}"), 2);
        }
        $this->assertSame(bcsub('0', $owed, 2), $books['balances']['payables']);
        $this->assertSame([], DB::table('accounting_posting_failures')->pluck('error')->all());
    }
}
