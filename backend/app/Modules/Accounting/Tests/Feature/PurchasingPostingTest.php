<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplyChain;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * ACC1 §3: the journals of goods receipts (ST2a discounts, SC3 landed charges), purchase
 * returns (receipt-based and direct), supplier payments, refunds and their voids.
 */
class PurchasingPostingTest extends TestCase
{
    use BuildsProcurement, BuildsSupplyChain, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    public function test_a_goods_receipt_posts_landed_inventory_input_vat_and_both_payables(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $this->postFrom($org);
        $pran = $this->supplier($org, 'Pran');
        $forwarder = $this->supplier($org, 'Sea Freight Co');
        $this->actingAsUser($admin);

        // 10 × 20 − 10 % = 180 + 15 % VAT 27 = 207; freight 100 + 15 VAT billed by the forwarder;
        // handling 10 on Pran's invoice → landed 290, payable to Pran 217.
        $receipt = $this->receive($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '20', 'discount_percent' => '10', 'tax_rate' => '15']], [
            ['type' => 'freight', 'amount' => '100', 'tax_amount' => '15', 'allocation' => 'value', 'charge_supplier_id' => $forwarder->id],
            ['type' => 'handling', 'amount' => '10', 'allocation' => 'quantity'],
        ])->assertJsonPath('data.landed_total', '290.00')->assertJsonPath('data.payable_total', '217.00')->json('data');

        $this->assertSame([
            'dr inventory 290.00',
            'dr vat_input 42.00',
            "cr payables 217.00 supplier:{$pran->id}",
            "cr payables 115.00 supplier:{$forwarder->id}",
        ], $this->journalLines('goods_receipt', $receipt['id'], branchId: $branch->id));
        $this->assertSame($this->today(), substr((string) $this->journal('goods_receipt', $receipt['id'])->date, 0, 10));

        // Receipt-based return of 2 units at the effective cost 18: 36 + 15 % = 41.40.
        $return = $this->postJson('/api/v1/purchasing/receipts/'.$receipt['id'].'/returns', [
            'reason' => 'Damaged in transit', 'lines' => [['goods_receipt_line_id' => $receipt['lines'][0]['id'], 'quantity' => '2']],
        ])->assertCreated()->assertJsonPath('data.total', '41.40')->json('data');
        $this->assertSame([
            "dr payables 41.40 supplier:{$pran->id}", 'cr inventory 36.00', 'cr vat_input 5.40',
        ], $this->journalLines('purchase_return', $return['id'], branchId: $branch->id));

        // A direct return (no receipt), credited at the given cost.
        $direct = $this->postJson('/api/v1/purchasing/returns', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'reason' => 'Bought before go-live',
            'lines' => [['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '25']],
        ])->assertCreated()->json('data');
        $this->assertSame(["dr payables 25.00 supplier:{$pran->id}", 'cr inventory 25.00'], $this->journalLines('purchase_return', $direct['id']));

        // Payables in the books = the suppliers' balances.
        $books = $this->books($org);
        $this->assertSame('-265.60', $books['balances']['payables']);
        $this->assertSame('150.60', $this->balance($pran->id));
        $this->assertSame('115.00', $this->balance($forwarder->id));
    }

    public function test_supplier_payments_refunds_and_their_voids(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch] = $this->procurementWorld();
        $this->postFrom($org);
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);

        $payment = $this->money('/api/v1/purchasing/payments', ['supplier_id' => $pran->id, 'branch_id' => $branch->id, 'amount' => '300', 'method' => 'bank_transfer', 'paid_on' => $this->today(), 'reference' => 'TT-1'])->json('data');
        $this->assertSame(["dr payables 300.00 supplier:{$pran->id}", 'cr bank 300.00'], $this->journalLines('supplier_payment', $payment['id'], branchId: $branch->id));

        $refund = $this->money('/api/v1/purchasing/supplier-refunds', ['supplier_id' => $pran->id, 'branch_id' => $branch->id, 'amount' => '50', 'method' => 'mobile_banking', 'received_on' => $this->today()])->json('data');
        $this->assertSame(['dr mobile 50.00', "cr payables 50.00 supplier:{$pran->id}"], $this->journalLines('supplier_refund', $refund['id'], branchId: $branch->id));

        $this->postJson("/api/v1/purchasing/payments/{$payment['id']}/void", ['reason' => 'Bounced'])->assertOk();
        $this->postJson("/api/v1/purchasing/supplier-refunds/{$refund['id']}/void", ['reason' => 'Typed twice'])->assertOk();

        $this->assertSame(["cr payables 300.00 supplier:{$pran->id}", 'dr bank 300.00'], $this->journalLines('supplier_payment_void', $payment['id'], 'reversal', $branch->id));
        $this->assertSame(['cr mobile 50.00', "dr payables 50.00 supplier:{$pran->id}"], $this->journalLines('supplier_refund_void', $refund['id'], 'reversal', $branch->id));
        $this->assertSame($this->journal('supplier_payment', $payment['id'])->id, $this->journal('supplier_payment_void', $payment['id'], 'reversal')->reverses_journal_id);

        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(1, $this->journalCount('supplier_payment_void', $payment['id']));
        $books = $this->books($org);
        $this->assertSame('0.00', $books['balances']['payables']);
        $this->assertSame('0.00', $books['balances']['bank']);
    }

    /**
     * @param  list<array<string, mixed>>  $lines
     * @param  list<array<string, mixed>>  $charges
     */
    private function receive(string $supplierId, string $store, array $lines, array $charges = []): TestResponse
    {
        return $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $supplierId, 'store_id' => $store, 'invoice_date' => $this->today(), 'lines' => $lines, 'charges' => $charges,
        ])->assertCreated();
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function money(string $url, array $data): TestResponse
    {
        return $this->postJson($url, $data, ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
    }

    private function balance(string $supplierId): string
    {
        return $this->getJson("/api/v1/purchasing/supplier-balances?supplier_ids[]={$supplierId}")->assertOk()->json("data.{$supplierId}");
    }
}
