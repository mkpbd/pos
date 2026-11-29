<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Accounting\Application\Posting\Rules\LandedCostVoucherRule;
use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Purchasing\Application\Actions\PostLandedCostVoucher;
use App\Modules\Purchasing\Infrastructure\Models\LandedCostVoucher;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use Illuminate\Database\Query\Builder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\TestCase;

/**
 * ACC1b §A: a landed cost voucher (SC3) posted after its goods receipt — the share on stock
 * still on hand raises inventory, the share on stock already gone is the "Landed cost on sold
 * stock" expense, the charge VAT is input VAT and the whole bill is owed to the charge supplier.
 */
class LandedCostPostingTest extends TestCase
{
    use BuildsProcurement, ReadsJournals, RefreshDatabase;

    public function test_a_posted_voucher_posts_inventory_the_sold_share_input_vat_and_the_payable_once(): void
    {
        ['voucher' => $voucher, 'forwarder' => $forwarder, 'branch' => $branch, 'org' => $org] = $this->draftVoucher();
        $this->assertSame(0, $this->journalCount('landed_cost_voucher', $voucher), 'a draft posts nothing');

        $this->postVoucher($voucher)->assertOk()->assertJsonPath('data.on_hand_total', '30.00')->assertJsonPath('data.consumed_total', '20.00');

        $category = DB::table('expenses')->where('reference', 'LCV-000001')->value('expense_category_id');
        $this->assertSame([
            'dr inventory 30.00', "dr expense_category:{$category} 20.00", 'dr vat_input 5.00', "cr payables 55.00 supplier:{$forwarder}",
        ], $this->journalLines('landed_cost_voucher', $voucher, branchId: $branch));
        $this->assertSame($this->today(), substr((string) $this->journal('landed_cost_voucher', $voucher)->date, 0, 10));
        $this->assertSame(0, DB::table('journals')->where('source_type', 'expense')->count(), 'the on-account expense is posted with the voucher');

        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(1, $this->journalCount('landed_cost_voucher', $voucher));

        // Inventory in the books = the stock valuation (100 received − 40 written off + 30); the forwarder is owed 55.
        $books = $this->books($org);
        $this->assertSame($books['debit'], $books['credit']);
        $this->assertSame($books['assets'], $books['liabilities_and_equity']);
        $this->assertSame($this->getJson('/api/v1/inventory/valuation')->json('data.total'), $books['balances']['inventory']);
        $this->assertSame('90.00', $books['balances']['inventory']);
        $this->assertSame('-155.00', $books['balances']['payables']);
        $this->assertSame('55.00', $this->getJson("/api/v1/purchasing/supplier-balances?supplier_ids[]={$forwarder}")->json("data.{$forwarder}"));
    }

    public function test_accounting_post_backfills_a_voucher_that_was_never_queued(): void
    {
        Queue::fake();
        ['voucher' => $voucher] = $this->draftVoucher();
        $this->postVoucher($voucher)->assertOk();
        $this->assertSame(0, $this->journalCount('landed_cost_voucher', $voucher));

        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(1, $this->journalCount('landed_cost_voucher', $voucher));
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(1, $this->journalCount('landed_cost_voucher', $voucher));
    }

    public function test_a_rolled_back_voucher_posts_nothing_and_a_failure_does_not_break_posting_the_voucher(): void
    {
        ['voucher' => $voucher, 'org' => $org, 'admin' => $admin] = $this->draftVoucher();

        try {
            $this->inTenant($org, fn () => DB::transaction(function () use ($admin, $voucher) {
                app(PostLandedCostVoucher::class)($admin, LandedCostVoucher::query()->findOrFail($voucher));

                throw new RuntimeException('the caller fails afterwards');
            }));
            $this->fail('The transaction should have been rolled back.');
        } catch (RuntimeException $e) {
            $this->assertSame('the caller fails afterwards', $e->getMessage());
        }
        $this->assertSame('draft', DB::table('landed_cost_vouchers')->where('id', $voucher)->value('status'));
        $this->assertSame(0, $this->journalCount('landed_cost_voucher', $voucher));
        $this->assertSame(0, DB::table('accounting_posting_failures')->count());

        $rules = app(PostingRules::class);
        $rules->add(new class implements PostingRule
        {
            public function sourceType(): string
            {
                return 'landed_cost_voucher';
            }

            public function build(string $organizationId, string $sourceId): ?JournalDraft
            {
                throw new RuntimeException('Ledger unavailable');
            }

            public function candidates(string $organizationId, string $fromDate): Builder
            {
                return DB::table('landed_cost_vouchers')->whereRaw('false')->select('id as source_id');
            }
        });
        $this->postVoucher($voucher)->assertOk()->assertJsonPath('data.status', 'posted');
        $this->assertSame(0, $this->journalCount('landed_cost_voucher', $voucher));
        $this->assertSame('Ledger unavailable', DB::table('accounting_posting_failures')->where('source_type', 'landed_cost_voucher')->where('source_id', $voucher)->value('error'));

        $rules->add(app(LandedCostVoucherRule::class));
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(1, $this->journalCount('landed_cost_voucher', $voucher));
        $this->assertSame(0, DB::table('accounting_posting_failures')->count());
    }

    /**
     * 10 juice received from Pran at 10 (no VAT), 4 written off, then a draft voucher of the
     * forwarder's late freight bill: 50 + 5 VAT, allocated by value.
     *
     * @return array<string, mixed>
     */
    private function draftVoucher(): array
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $this->postFrom($org);
        $pran = $this->supplier($org, 'Pran');
        $forwarder = $this->supplier($org, 'Sea Freight Co');
        $this->actingAsUser($admin);
        $receipt = $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'invoice_date' => $this->today(),
            'lines' => [['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '10', 'tax_rate' => '0']],
        ])->assertCreated()->json('data.id');
        $this->adjust($store, 'damage', ['variant_id' => $juice->id, 'quantity' => '-4']);
        $voucher = $this->postJson('/api/v1/purchasing/landed-cost-vouchers', [
            'branch_id' => $branch->id, 'voucher_date' => $this->today(), 'charge_supplier_id' => $forwarder->id, 'reference' => 'FWD-77',
            'charges' => [['type' => 'freight', 'amount' => '50', 'tax_amount' => '5', 'allocation' => 'value']],
            'receipt_ids' => [$receipt],
        ])->assertCreated()->json('data.id');

        return ['voucher' => $voucher, 'forwarder' => $forwarder->id, 'branch' => $branch->id, 'org' => $org, 'admin' => $admin];
    }

    private function postVoucher(string $voucherId): TestResponse
    {
        return $this->postJson("/api/v1/purchasing/landed-cost-vouchers/{$voucherId}/post", [], ['Idempotency-Key' => (string) Str::uuid()]);
    }
}
