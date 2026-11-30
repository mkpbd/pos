<?php

namespace App\Modules\Inventory\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Branches\Infrastructure\Models\Store;
use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\StockChange;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplyChain;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Sms\Infrastructure\Models\SmsMessage;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SC6 §1: the batch trace, recalls (the sales block in the ledger's allocation, customer texts,
 * lifting) and the recalls list.
 */
class BatchRecallTest extends TestCase
{
    use BuildsSupplyChain, InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    private Organization $org;

    private User $admin;

    private string $store;

    private ProductVariant $pills;

    protected function setUp(): void
    {
        parent::setUp();
        config(['logging.channels.sms' => config('logging.channels.null')]);
        ['admin' => $this->admin, 'organization' => $this->org] = $this->provisionTenant('Alpha');
        $this->pills = $this->sellable($this->org, 'Pills', '5.00', ['batches' => true]);
        $this->store = $this->mainStoreId($this->org);
        $this->actingAsUser($this->admin);
    }

    private function batchId(string $number): string
    {
        return (string) DB::table('batches')->where('batch_number', $number)->value('id');
    }

    private function sell(string $quantity, ?string $customerId = null, int $status = 201): TestResponse
    {
        return $this->checkout($this->cart($this->store, [[$this->pills, $quantity]], [['cash', number_format((float) $quantity * 5, 2, '.', '')]], array_filter(['customer_id' => $customerId])))
            ->assertStatus($status);
    }

    private function customerWithPhone(string $name, ?string $phone): string
    {
        $customer = $this->customer($this->org, $name);
        $this->inTenant($this->org, fn () => $customer->forceFill(['phone' => $phone])->save());

        return $customer->id;
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function recall(string $batchId, array $body = [], int $status = 200): TestResponse
    {
        return $this->postJson("/api/v1/inventory/batches/{$batchId}/recall", $body + ['reason' => 'Contamination reported by the maker', 'block_sales' => true, 'notify_customers' => false], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertStatus($status);
    }

    private function lift(string $batchId, int $status = 200): TestResponse
    {
        return $this->postJson("/api/v1/inventory/batches/{$batchId}/lift-recall", ['note' => 'Lab test passed'], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertStatus($status);
    }

    /** @return array<string, string> batch number => quantity at the main store */
    private function levels(): array
    {
        return DB::table('stock_levels as l')->join('batches as b', 'b.id', '=', 'l.batch_id')
            ->where('l.store_id', $this->store)->orderBy('b.batch_number')->pluck('l.quantity', 'b.batch_number')
            ->map(fn ($q) => (string) $q)->all();
    }

    private function enableSms(): void
    {
        $this->patchJson('/api/v1/sms/settings', ['is_enabled' => true, 'driver' => 'log'])->assertOk();
    }

    public function test_the_trace_follows_the_batch_through_receipts_sales_returns_transfers_and_write_offs(): void
    {
        $north = $this->createBranch($this->org, 'NORTH');
        $northStore = $this->inTenant($this->org, fn () => Store::query()->where('branch_id', $north->id)->firstOrFail()->id);
        $pran = $this->supplier($this->org, 'Pran');
        $receipt = $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $pran->id, 'store_id' => $this->store, 'invoice_date' => now()->toDateString(), 'lines' => [
                ['variant_id' => $this->pills->id, 'quantity' => '20', 'unit_cost' => '1.00', 'batch_number' => 'P-1', 'expires_on' => now()->addYear()->toDateString()],
                ['variant_id' => $this->pills->id, 'quantity' => '10', 'unit_cost' => '1.00', 'batch_number' => 'P-2', 'expires_on' => now()->addYears(2)->toDateString()],
            ],
        ])->assertCreated()->json('data');
        $p1 = $this->batchId('P-1');
        $rahim = $this->customerWithPhone('Rahim Uddin', '01712345678');
        $karim = $this->customerWithPhone('Karim Mia', '01812345678');

        $saleA = $this->sell('4', $rahim)->json('data');
        $this->sell('2');
        $cancelled = $this->sell('1', $karim)->json('data');
        $this->postJson("/api/v1/sales/{$cancelled['id']}/cancel", ['reason' => 'Wrong items'])->assertOk();
        $this->postJson('/api/v1/returns', [
            'sale_id' => $saleA['id'],
            'lines' => [['sale_line_id' => $saleA['lines'][0]['id'], 'quantity' => '1']],
            'refunds' => [['method' => 'cash', 'amount' => '5.00']],
        ], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
        $transfer = $this->postJson('/api/v1/inventory/transfers', [
            'from_store_id' => $this->store, 'to_store_id' => $northStore,
            'lines' => [['variant_id' => $this->pills->id, 'quantity' => '3', 'batch_id' => $p1]],
        ])->assertCreated()->json('data');
        $this->postJson("/api/v1/inventory/transfers/{$transfer['id']}/receive")->assertOk();
        $this->adjust($this->store, 'damage', ['variant_id' => $this->pills->id, 'quantity' => '-1', 'batch_id' => $p1]);
        $this->postJson('/api/v1/purchasing/returns', [
            'supplier_id' => $pran->id, 'store_id' => $this->store, 'reason' => 'Short dated', 'lines' => [['variant_id' => $this->pills->id, 'quantity' => '2', 'batch_id' => $p1]],
        ])->assertCreated();

        $trace = $this->getJson("/api/v1/inventory/batches/{$p1}/trace")->assertOk()->json('data');
        $this->assertSame(['P-1', 'Pills', null], [$trace['batch']['batch_number'], $trace['batch']['variant']['product_name'], $trace['batch']['recall']]);
        $this->assertSame(['received' => '20.000', 'sold' => '6.000', 'returned_by_customers' => '1.000', 'returned_to_supplier' => '2.000', 'written_off' => '1.000', 'on_hand' => '12.000'], $trace['totals']);
        $this->assertEqualsCanonicalizing([[$this->store, '9.000'], [$northStore, '3.000']], array_map(fn (array $r) => [$r['store']['id'], $r['quantity']], $trace['on_hand']));
        $this->assertSame(1, $trace['receipts']['count']);
        $this->assertSame([$receipt['number'], 'Pran', '20.000'], [$trace['receipts']['rows'][0]['number'], $trace['receipts']['rows'][0]['supplier']['name'], $trace['receipts']['rows'][0]['quantity']]);
        // The cancelled sale kept nothing, so it is not listed.
        $this->assertSame(2, $trace['sales']['count']);
        $sales = collect($trace['sales']['rows'])->keyBy('number');
        $this->assertSame(['4.000', 'Rahim Uddin', '017••••678'], [$sales[$saleA['number']]['quantity'], $sales[$saleA['number']]['customer']['name'], $sales[$saleA['number']]['customer']['phone_masked']]);
        $this->assertSame(['Walk-in', null], [$sales->firstWhere('quantity', '2.000')['customer']['name'], $sales->firstWhere('quantity', '2.000')['customer']['phone_masked']]);
        $this->assertSame(0, $trace['web_orders']['count']);
        $this->assertSame([1, 'sale_return', '1.000'], [$trace['returns']['count'], $trace['returns']['rows'][0]['kind'], $trace['returns']['rows'][0]['quantity']]);
        $moves = collect($trace['moves']['rows'])->mapWithKeys(fn (array $m) => [$m['type'] => $m['quantity']])->all();
        $this->assertEqualsCanonicalizing(['transfer_out' => '-3.000', 'transfer_in' => '3.000', 'adjustment_out' => '-1.000', 'purchase_return' => '-2.000'], $moves);
        $this->assertSame('damage', collect($trace['moves']['rows'])->firstWhere('type', 'adjustment_out')['reason']);
        $this->assertSame('Pran', collect($trace['moves']['rows'])->firstWhere('type', 'purchase_return')['supplier']['name']);
        $this->assertStringNotContainsString('01712345678', $this->getJson("/api/v1/inventory/batches/{$p1}/trace")->getContent());

        // The other batch only saw its receipt.
        $this->getJson('/api/v1/inventory/batches/'.$this->batchId('P-2').'/trace')->assertOk()
            ->assertJsonPath('data.totals.received', '10.000')->assertJsonPath('data.totals.sold', '0.000')->assertJsonPath('data.sales.count', 0);

        // Without customers.view the customers are left out; a branch-bound user sees only their branch.
        $keeper = $this->createUserWithRole($this->org, SystemRole::InventoryManager, [$north->id]);
        $view = $this->actingAsUser($keeper)->getJson("/api/v1/inventory/batches/{$p1}/trace")->assertOk()->json('data');
        $this->assertSame([['store' => $view['on_hand'][0]['store'], 'quantity' => '3.000']], $view['on_hand']);
        $this->assertSame(['3.000', '0.000', 0, 1], [$view['totals']['on_hand'], $view['totals']['received'], $view['sales']['count'], $view['moves']['count']]);
        $this->assertNull($view['recall_preview'], 'no inventory.recall');
        $mainBranch = $this->inTenant($this->org, fn () => Store::query()->whereKey($this->store)->firstOrFail()->branch_id);
        $manager = $this->createUserWithRole($this->org, SystemRole::InventoryManager, [$mainBranch]);
        $rows = $this->actingAsUser($manager)->getJson("/api/v1/inventory/batches/{$p1}/trace")->assertOk()->json('data.sales.rows');
        $this->assertCount(2, $rows);
        $this->assertArrayNotHasKey('customer', $rows[0]);
    }

    public function test_a_blocking_recall_keeps_the_batch_out_of_sales_until_it_is_lifted(): void
    {
        $this->stockUp($this->store, $this->pills, '5', '1.00', 'R-1', now()->addMonth()->toDateString());
        $this->stockUp($this->store, $this->pills, '5', '1.00', 'R-2', now()->addMonths(6)->toDateString());
        $r1 = $this->batchId('R-1');

        $recalled = $this->recall($r1)->json('data.batch');
        $this->assertSame(['active', true, 'Contamination reported by the maker', $this->admin->id], [$recalled['recall']['state'], $recalled['recall']['blocks_sales'], $recalled['recall']['reason'], $recalled['recall']['recalled_by']['id']]);

        // First expiry first out skips the recalled batch; with only the recalled batch left, the sale fails.
        $this->sell('3');
        $this->assertSame(['R-1' => '5.000', 'R-2' => '2.000'], $this->levels());
        $this->sell('3', status: 422)->assertJsonPath('error.code', 'INSUFFICIENT_STOCK')->assertJsonPath('error.details.available', '2.000');

        // A sale naming the batch is refused; a write-off of it is not.
        try {
            $this->inTenant($this->org, fn () => DB::transaction(fn () => app(StockLedger::class)->post(
                [new StockChange($this->store, $this->pills->id, $r1, MovementType::Sale, '1')],
                new StockReference('sale', (string) Str::uuid(), 'TEST'),
            )));
            $this->fail('A sale of a recalled batch must be refused.');
        } catch (BusinessRuleViolation $e) {
            $this->assertSame('BATCH_RECALLED', $e->errorCode);
        }
        $this->adjust($this->store, 'damage', ['variant_id' => $this->pills->id, 'quantity' => '-1', 'batch_id' => $r1]);

        // Repeating the recall changes nothing.
        $again = $this->recall($r1, ['reason' => 'Other words', 'block_sales' => false])->json('data.batch.recall');
        $this->assertSame([$recalled['recall']['recalled_at'], 'Contamination reported by the maker', true], [$again['recalled_at'], $again['reason'], $again['blocks_sales']]);
        $this->assertSame(1, (int) DB::table('batches')->where('id', $r1)->value('recall_count'));

        $listed = $this->getJson('/api/v1/inventory/recalls')->assertOk()->json('data');
        $this->assertCount(1, $listed);
        $this->assertSame(['R-1', 'Pills', true, 'active', '4.000', 0], [$listed[0]['batch']['batch_number'], $listed[0]['variant']['product_name'], $listed[0]['blocks_sales'], $listed[0]['state'], $listed[0]['on_hand'], $listed[0]['notified']]);

        $lifted = $this->lift($r1)->json('data.batch.recall');
        $this->assertSame(['lifted', false, 'Lab test passed'], [$lifted['state'], $lifted['blocks_sales'], $lifted['lift_note']]);
        $this->lift($r1); // idempotent
        $this->sell('3');
        $this->assertSame(['R-1' => '1.000', 'R-2' => '2.000'], $this->levels());
        $this->getJson('/api/v1/inventory/recalls')->assertOk()->assertJsonPath('data.0.state', 'lifted')->assertJsonPath('data.0.blocks_sales', false);

        // A recall without the block leaves sales alone; recalling again after a lift is a new recall.
        $this->recall($r1, ['block_sales' => false])->assertJsonPath('data.batch.recall.state', 'active');
        $this->assertSame(2, (int) DB::table('batches')->where('id', $r1)->value('recall_count'));
        $this->sell('1');
        $this->assertSame(['R-1' => '0.000', 'R-2' => '2.000'], $this->levels());

        $this->assertSame(['batch.recalled', 'batch.recall_lifted', 'batch.recalled'], AuditLog::query()->withoutGlobalScopes()->where('subject_id', $r1)->orderBy('created_at')->orderBy('id')->pluck('action')->all());
        $this->lift($this->batchId('R-2'), 422)->assertJsonPath('error.code', 'BATCH_NOT_RECALLED');
    }

    public function test_customers_get_one_text_per_phone_and_recall(): void
    {
        $this->inTenant($this->org, fn () => $this->org->forceFill(['phone' => '029998877'])->save());
        $this->stockUp($this->store, $this->pills, '20', '1.00', 'N-1', now()->addMonth()->toDateString());
        $n1 = $this->batchId('N-1');
        $rahim = $this->customerWithPhone('Rahim Uddin', '01712345678');
        $rahima = $this->customerWithPhone('Rahima Begum', '+880 1712-345678'); // the same phone
        $karim = $this->customerWithPhone('Karim Mia', '01812345678');
        $nophone = $this->customerWithPhone('No Phone', null);
        foreach ([$rahim, $rahima, $karim, $karim, $nophone, null] as $customer) {
            $this->sell('1', $customer);
        }

        // Texting needs SMS switched on; nothing changes when it is not.
        $this->recall($n1, ['notify_customers' => true], 422)->assertJsonPath('error.code', 'SMS_NOT_READY');
        $this->assertNull(DB::table('batches')->where('id', $n1)->value('recalled_at'));
        $this->enableSms();
        $this->patchJson('/api/v1/sms/settings', ['templates' => ['batch_recall' => ['enabled' => false]]])->assertOk();
        $this->recall($n1, ['notify_customers' => true], 422)->assertJsonPath('error.code', 'SMS_TEMPLATE_OFF');
        $this->patchJson('/api/v1/sms/settings', ['templates' => ['batch_recall' => ['enabled' => true]]])->assertOk();

        $preview = $this->getJson("/api/v1/inventory/batches/{$n1}/trace")->assertOk()->json('data.recall_preview');
        $this->assertSame([true, true, 2], [$preview['sms_ready'], $preview['template_enabled'], $preview['recipients']]);
        $this->assertStringContainsString('Pills, batch N-1, has been recalled', $preview['message']);
        $this->assertStringContainsString('029998877', $preview['message']);

        $this->recall($n1, ['notify_customers' => true, 'block_sales' => false])
            ->assertJsonPath('data.notices', ['recipients' => 2, 'queued' => 2, 'skipped' => 0, 'failed' => 0, 'already_notified' => 0]);
        $messages = SmsMessage::query()->withoutGlobalScopes()->where('purpose', 'batch_recall')->orderBy('to_phone')->get();
        $this->assertSame(['01712345678', '01812345678'], $messages->pluck('to_phone')->all());
        $this->assertSame([$preview['message']], $messages->pluck('body')->unique()->values()->all());
        $this->assertSame(['batch', $n1], [$messages[0]->related_type, $messages[0]->related_id]);
        $notices = DB::table('batch_recall_notices')->where('batch_id', $n1)->orderBy('phone_masked')->get();
        $this->assertSame(['017••••678', '018••••678'], $notices->pluck('phone_masked')->all());
        $this->assertSame([$rahim, $karim], $notices->pluck('customer_id')->all());
        $this->assertSame(['queued'], $notices->pluck('status')->unique()->values()->all());

        // No second text to the same phone for the same recall.
        $this->recall($n1, ['notify_customers' => true])
            ->assertJsonPath('data.notices', ['recipients' => 2, 'queued' => 0, 'skipped' => 0, 'failed' => 0, 'already_notified' => 2]);
        $this->assertSame(2, SmsMessage::query()->withoutGlobalScopes()->where('purpose', 'batch_recall')->count());
        $this->getJson('/api/v1/inventory/recalls')->assertJsonPath('data.0.notified', 2);

        // A new recall texts again, with the message typed for it.
        $this->lift($n1);
        $this->recall($n1, ['notify_customers' => true, 'message' => 'Alpha: please return Pills N-1 today.'])->assertJsonPath('data.notices.queued', 2)
            ->assertJsonPath('data.batch.recall.notified', 2);
        $this->assertSame(2, SmsMessage::query()->withoutGlobalScopes()->where('body', 'Alpha: please return Pills N-1 today.')->count());

        $audits = AuditLog::query()->withoutGlobalScopes()->where('subject_id', $n1)->get();
        $this->assertSame(3, $audits->where('action', 'batch.recall_notified')->count());
        $this->assertStringNotContainsString('1712345678', $audits->toJson(JSON_UNESCAPED_UNICODE));
        $this->assertStringNotContainsString('1712345678', DB::table('batch_recall_notices')->get()->toJson(JSON_UNESCAPED_UNICODE));
    }

    public function test_permissions_and_isolation(): void
    {
        $main = $this->inTenant($this->org, fn () => Store::query()->whereKey($this->store)->firstOrFail()->branch_id);
        $this->stockUp($this->store, $this->pills, '5', '1.00', 'I-1', now()->addMonth()->toDateString());
        $i1 = $this->batchId('I-1');

        $cashier = $this->createUserWithRole($this->org, SystemRole::Cashier, [$main]);
        $this->actingAsUser($cashier)->getJson("/api/v1/inventory/batches/{$i1}/trace")->assertForbidden();
        $this->getJson('/api/v1/inventory/recalls')->assertForbidden();
        $keeper = $this->createUserWithRole($this->org, SystemRole::InventoryManager, [$main]);
        $this->actingAsUser($keeper)->getJson("/api/v1/inventory/batches/{$i1}/trace")->assertOk();
        $this->recall($i1, [], 403);
        $manager = $this->createUserWithRole($this->org, SystemRole::BranchManager, [$main]);
        $this->actingAsUser($manager)->recall($i1)->assertJsonPath('data.batch.recall.recalled_by.id', $manager->id);
        $this->lift($i1);
        $this->postJson("/api/v1/inventory/batches/{$i1}/recall", ['reason' => 'x', 'block_sales' => true, 'notify_customers' => false])->assertStatus(428);
        $this->recall($i1, ['reason' => ''], 422);

        ['admin' => $rivalAdmin] = $this->provisionTenant('Rival');
        $this->actingAsUser($rivalAdmin)->getJson("/api/v1/inventory/batches/{$i1}/trace")->assertNotFound();
        $this->recall($i1, [], 404);
        $this->lift($i1, 404);
        $this->getJson('/api/v1/inventory/recalls')->assertOk()->assertJsonCount(0, 'data');
    }
}
