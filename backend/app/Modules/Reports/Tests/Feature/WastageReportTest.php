<?php

namespace App\Modules\Reports\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC6 §3: the wastage report — write-offs, stocktake losses and transfer losses, and the
 * rejections at receiving apart; its adjustment part equals the losses in the books.
 */
class WastageReportTest extends TestCase
{
    use BuildsProcurement, ReadsJournals, RefreshDatabase;

    /**
     * @param  array<string, mixed>  $params
     */
    private function wastage(array $params = []): TestResponse
    {
        return $this->getJson('/api/v1/reports/wastage?'.http_build_query($params + ['date_from' => $this->today(), 'date_to' => $this->today()]))->assertOk();
    }

    public function test_wastage_by_reason_product_store_and_month_matches_the_books(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $this->postFrom($org);
        $syrup = $this->stockedVariant($org, 'Syrup');
        $north = $this->createBranch($org, 'NORTH');
        $northStore = $north->stores()->firstOrFail()->id;
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]);
        $this->actingAsUser($admin);
        $this->adjust($store, 'opening', ['variant_id' => $juice->id, 'quantity' => '1000', 'unit_cost' => '40']);
        $this->adjust($store, 'opening', ['variant_id' => $syrup->id, 'quantity' => '50', 'unit_cost' => '10']);

        $this->adjust($store, 'damage', ['variant_id' => $juice->id, 'quantity' => '-2']); // 80.00
        $approved = $this->adjust($store, 'expiry', ['variant_id' => $juice->id, 'quantity' => '-150'])->json('data.id'); // 6000.00, approved
        $this->adjust($store, 'theft', ['variant_id' => $juice->id, 'quantity' => '-130'])->assertJsonPath('data.status', 'pending_approval'); // stays pending
        $this->actingAsUser($manager)->postJson("/api/v1/inventory/adjustments/{$approved}/approve")->assertOk();
        $this->actingAsUser($admin);
        $this->adjust($store, 'correction', ['variant_id' => $syrup->id, 'quantity' => '5', 'unit_cost' => '10']); // a gain: not wastage
        $this->adjust($store, 'correction', ['variant_id' => $syrup->id, 'quantity' => '-1']); // 10.00

        // Stocktake: 54 syrup on hand, 52 counted → 20.00.
        $stocktake = $this->postJson('/api/v1/inventory/stocktakes', ['store_id' => $store, 'scope' => 'all'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/inventory/stocktakes/{$stocktake}/start")->assertOk();
        $this->putJson("/api/v1/inventory/stocktakes/{$stocktake}/lines", ['lines' => [['variant_id' => $syrup->id, 'counted_quantity' => '52']]])->assertOk();
        $this->postJson("/api/v1/inventory/stocktakes/{$stocktake}/post", ['uncounted_policy' => 'ignore'])->assertOk();

        // Transfer: 10 sent, 7 received, 1 damaged, 2 short → 3 × 40 = 120.00 (to the north branch).
        $transfer = $this->postJson('/api/v1/inventory/transfers', ['from_store_id' => $store, 'to_store_id' => $northStore, 'lines' => [['variant_id' => $juice->id, 'quantity' => '10']]])
            ->assertCreated()->json('data');
        $this->postJson("/api/v1/inventory/transfers/{$transfer['id']}/receive", ['lines' => [
            ['line_id' => $transfer['lines'][0]['id'], 'received_quantity' => '7', 'damaged_quantity' => '1'],
        ]])->assertOk()->assertJsonPath('data.loss_total', '120.00');

        // Rejected at receiving: 4 × 30 — information only.
        $pran = $this->supplier($org, 'Pran');
        $this->postJson('/api/v1/purchasing/receipts', ['supplier_id' => $pran->id, 'store_id' => $store, 'invoice_date' => $this->today(), 'lines' => [
            ['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '30', 'rejected_quantity' => '4', 'rejection_reason' => 'damaged'],
        ]])->assertCreated();

        $response = $this->wastage()->assertJsonPath('meta.totals', ['quantity' => '158.000', 'value' => '6230.00', 'share' => '100.00']);
        $rows = $response->json('data');
        $this->assertSame(['Expiry', 'Lost in transfer', 'Damage', 'Stocktake', 'Correction', 'Rejected at receiving'], array_column($rows, 'group'));
        $this->assertSame(['6000.00', '120.00', '80.00', '20.00', '10.00', '120.00'], array_column($rows, 'value'));
        $this->assertSame(['150.000', '3.000', '2.000', '2.000', '1.000', '4.000'], array_column($rows, 'quantity'));
        $this->assertSame(['96.31', '1.93', '1.28', '0.32', '0.16', null], array_column($rows, 'share'));
        $this->assertSame([false, false, false, false, false, true], array_column($rows, 'info_only'));

        // The write-off and stocktake losses are the books' inventory adjustment losses.
        $this->artisan('accounting:post')->assertSuccessful();
        $books = DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->where('l.organization_id', $org->id)->where('a.system_key', 'inventory_adjustments')->sum('l.debit');
        $this->assertSame('6110.00', bcadd((string) $books, '0', 2));
        $this->assertSame('6110.00', bcsub($response->json('meta.totals.value'), '120.00', 2), 'all but the transfer loss is in the books');

        $byProduct = $this->wastage(['group_by' => 'product'])->json('data');
        $this->assertSame([['Mango Juice', '155.000', '6200.00'], ['Syrup', '3.000', '30.00'], ['Rejected at receiving', '4.000', '120.00']],
            array_map(fn (array $r) => [$r['group'], $r['quantity'], $r['value']], $byProduct));
        $northName = DB::table('stores')->where('id', $northStore)->value('name');
        $this->assertSame([['Main Store', '6110.00'], [$northName, '120.00'], ['Rejected at receiving', '120.00']],
            array_map(fn (array $r) => [$r['group'], $r['value']], $this->wastage(['group_by' => 'store'])->json('data')));
        $this->assertSame(['No category', 'Rejected at receiving'], array_column($this->wastage(['group_by' => 'category'])->json('data'), 'group'));
        $this->assertSame([substr($this->today(), 0, 7), 'Rejected at receiving'], array_column($this->wastage(['group_by' => 'month'])->json('data'), 'group'));

        // Branch scope: the transfer loss belongs to the receiving branch.
        $this->assertSame(['Lost in transfer'], array_column($this->wastage(['branch_id' => $north->id])->json('data'), 'group'));
        $this->assertSame('6110.00', $this->wastage(['branch_id' => $branch->id])->json('meta.totals.value'));
        $this->getJson('/api/v1/reports/wastage?group_by=supplier&date_from='.$this->today().'&date_to='.$this->today())->assertStatus(422);
        ['admin' => $rival] = $this->provisionTenant('Rival');
        $this->actingAsUser($rival)->getJson('/api/v1/reports/wastage?date_from='.$this->today().'&date_to='.$this->today())->assertOk()->assertJsonCount(0, 'data');
    }
}
