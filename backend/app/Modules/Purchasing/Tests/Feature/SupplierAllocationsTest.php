<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Purchasing\Application\Actions\ApplySupplierCredit;
use App\Modules\Purchasing\Application\Actions\BackfillSupplierAllocations;
use App\Modules\Purchasing\Application\Queries\SupplierAccount;
use App\Modules\Purchasing\Infrastructure\Models\SupplierAllocation;
use App\Modules\Purchasing\Infrastructure\Models\SupplierPayment;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplierBills;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplyChain;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * SC4a: supplier credits (payments, returns, opening advances) settle bills (receipts, charges,
 * vouchers, refunds, opening balances) through `supplier_allocations`; the supplier balance never
 * changes. Today is 2026-11-20 in Dhaka throughout.
 */
class SupplierAllocationsTest extends TestCase
{
    use BuildsSupplierBills, BuildsSupplyChain, InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(CarbonImmutable::parse('2026-11-20 06:00:00', 'UTC')); // 12:00 in Dhaka
    }

    public function test_payments_allocate_oldest_first_explicitly_or_not_at_all_and_keep_advances(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $supplier = $this->supplier($org);
        $variant = $this->stockedVariant($org);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $old = $this->bill($supplier->id, $store, $variant->id, '50', '2026-09-21');                 // due 10-21 (terms 30)
        $mid = $this->bill($supplier->id, $store, $variant->id, '100', '2026-10-11', '2026-11-10');
        $new = $this->bill($supplier->id, $store, $variant->id, '200', '2026-10-31', '2026-11-30');
        $balance = fn () => $this->inTenant($org, fn () => app(SupplierAccount::class)->balances([$supplier->id])[$supplier->id]);
        $this->assertSame('350.00', $balance());

        // Neither allocations nor auto_allocate: oldest due date first.
        $p1 = $this->pay($supplier->id, $branch->id, '120', '2026-11-20')->assertCreated()->json('data');
        $bills = $this->bills();
        $this->assertSame(['paid', '50.00', '0.00'], [$bills[$old['number']]['status'], $bills[$old['number']]['paid'], $bills[$old['number']]['open']]);
        $this->assertSame(['partly_paid', '70.00', '30.00'], [$bills[$mid['number']]['status'], $bills[$mid['number']]['paid'], $bills[$mid['number']]['open']]);
        $this->assertSame(['open', '0.00', '200.00'], [$bills[$new['number']]['status'], $bills[$new['number']]['paid'], $bills[$new['number']]['open']]);
        $this->assertSame(['2026-10-21', 0, 10, 0], [$bills[$old['number']]['due_date'], $bills[$old['number']]['days_overdue'], $bills[$mid['number']]['days_overdue'], $bills[$new['number']]['days_overdue']]);
        $this->assertSame(['id' => $supplier->id, 'name' => 'Pran Distribution'], $bills[$new['number']]['supplier']);

        // An explicit list: the rest stays an advance.
        $this->pay($supplier->id, $branch->id, '100', '2026-11-20', ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $new['id'], 'amount' => '80']]])->assertCreated();
        $this->assertSame('120.00', $this->bills()[$new['number']]['open']);
        $credits = $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations")->assertOk()->json('data');
        $this->assertSame(['20.00', '20.00'], [$credits['advance'], $credits['unallocated_total']]);

        // auto_allocate false: all of it is an advance.
        $this->pay($supplier->id, $branch->id, '15', '2026-11-20', ['auto_allocate' => false])->assertCreated();
        $this->assertSame('35.00', $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations")->json('data.advance'));

        // Over-allocation is refused (bill side, then the payment's amount) and nothing is recorded.
        $payments = SupplierPayment::query()->withoutGlobalScopes()->count();
        $this->pay($supplier->id, $branch->id, '100', '2026-11-20', ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $mid['id'], 'amount' => '40']]])
            ->assertUnprocessable()->assertJsonPath('error.details', ['allocations.0.amount' => ["More than the bill's open amount (30.00)."]]);
        $this->pay($supplier->id, $branch->id, '10', '2026-11-20', ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $new['id'], 'amount' => '20']]])
            ->assertUnprocessable()->assertJsonStructure(['error' => ['details' => ['allocations.0.amount']]]);
        // The same bill twice cannot add up past its open amount either.
        $this->pay($supplier->id, $branch->id, '100', '2026-11-20', ['allocations' => [
            ['debit_type' => 'goods_receipt', 'debit_id' => $mid['id'], 'amount' => '20'], ['debit_type' => 'goods_receipt', 'debit_id' => $mid['id'], 'amount' => '20'],
        ]])->assertUnprocessable()->assertJsonStructure(['error' => ['details' => ['allocations.1.amount']]]);
        $this->pay($supplier->id, $branch->id, '10', '2026-11-20', ['allocations' => [['debit_type' => 'goods_receipt', 'amount' => '5']]])
            ->assertUnprocessable()->assertJsonStructure(['error' => ['details' => ['allocations.0.debit_id']]]);
        $this->assertSame($payments, SupplierPayment::query()->withoutGlobalScopes()->count());

        // Paying more than every open bill: the bills close, the rest is an advance.
        $this->pay($supplier->id, $branch->id, '1000', '2026-11-20')->assertCreated();
        $this->assertSame([], $this->bills(['status' => 'open']));
        $this->assertSame('885.00', $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations")->json('data.advance'));
        // The balance is exactly what it always was: 350 − 120 − 100 − 15 − 1000.
        $this->assertSame('-885.00', $balance());
        $this->assertSame('-885.00', $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/statement")->json('data.closing_balance'));

        // Every allocation is audited.
        $this->assertSame(SupplierAllocation::query()->count(), DB::table('audit_logs')->where('action', 'supplier_allocation.created')->count());
        $audit = DB::table('audit_logs')->where('action', 'supplier_allocation.created')->where('new_values->credit_id', $p1['id'])->where('new_values->debit_id', $old['id'])->first();
        $this->assertEquals(['credit_type' => 'payment', 'debit_type' => 'goods_receipt', 'amount' => '50.00', 'allocated_on' => '2026-11-20'],
            array_intersect_key(json_decode($audit->new_values, true), array_flip(['credit_type', 'debit_type', 'amount', 'allocated_on'])));
        $this->assertSame(['source' => 'payment'], json_decode($audit->context, true));
    }

    public function test_returns_refunds_and_voids_move_allocations(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $supplier = $this->supplier($org);
        $variant = $this->stockedVariant($org);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $older = $this->bill($supplier->id, $store, $variant->id, '100', '2026-10-01', '2026-10-15');
        $receipt = $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $supplier->id, 'store_id' => $store, 'invoice_date' => '2026-11-01', 'due_date' => '2026-12-01',
            'lines' => [['variant_id' => $variant->id, 'quantity' => '10', 'unit_cost' => '20', 'tax_rate' => '0']],
        ])->assertCreated()->json('data');

        // A return against a receipt settles that receipt first, though an older bill is open.
        $return = $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/returns", ['reason' => 'Damaged', 'lines' => [['goods_receipt_line_id' => $receipt['lines'][0]['id'], 'quantity' => '3']]])
            ->assertCreated()->json('data');
        $bills = $this->bills();
        $this->assertSame(['140.00', '100.00'], [$bills[$receipt['number']]['open'], $bills[$older['number']]['open']]);
        $detail = $this->getJson("/api/v1/purchasing/receipts/{$receipt['id']}")->assertOk()->json('data');
        $this->assertSame(['60.00', '140.00', 'partly_paid'], [$detail['paid'], $detail['open'], $detail['payment_status']]);
        $this->assertSame([['purchase_return', $return['id'], $return['number'], '2026-11-20', '60.00']],
            array_map(fn (array $a) => [$a['credit_type'], $a['credit_id'], $a['number'], $a['date'], $a['amount']], $detail['allocations']));

        // A direct return (no receipt) settles the oldest bill due.
        $this->postJson('/api/v1/purchasing/returns', ['supplier_id' => $supplier->id, 'store_id' => $store, 'reason' => 'Old stock',
            'lines' => [['variant_id' => $variant->id, 'quantity' => '1', 'unit_cost' => '30']]])->assertCreated();
        $this->assertSame('70.00', $this->bills()[$older['number']]['open']);

        // A refund consumes unallocated credit (an advance); what no credit covers stays open.
        $advance = $this->pay($supplier->id, $branch->id, '50', '2026-11-20', ['auto_allocate' => false])->assertCreated()->json('data');
        $refund = $this->supplierRefund($supplier->id, $branch->id, '30', '2026-11-20')->assertCreated()->json('data');
        $bills = $this->bills();
        $this->assertSame(['refund', 'paid', '0.00', '2026-11-20'], [$bills[$refund['number']]['type'], $bills[$refund['number']]['status'], $bills[$refund['number']]['open'], $bills[$refund['number']]['due_date']]);
        $this->assertSame('20.00', $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations")->json('data.advance'));
        $second = $this->supplierRefund($supplier->id, $branch->id, '45', '2026-11-20')->assertCreated()->json('data');
        $this->assertSame(['partly_paid', '25.00'], [$this->bills()[$second['number']]['status'], $this->bills()[$second['number']]['open']]);
        $this->assertSame('0.00', $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations")->json('data.advance'));

        // Voiding the refund frees the credit it consumed.
        $this->postJson("/api/v1/purchasing/supplier-refunds/{$second['id']}/void", ['reason' => 'Bounced'])->assertOk();
        $this->assertSame('20.00', $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations")->json('data.advance'));

        // Voiding a payment re-opens the bills it paid (audited with the amounts).
        $paid = $this->pay($supplier->id, $branch->id, '70', '2026-11-20')->assertCreated()->json('data');
        $this->assertSame('paid', $this->bills()[$older['number']]['status']);
        $this->postJson("/api/v1/purchasing/payments/{$paid['id']}/void", ['reason' => 'Wrong supplier'])->assertOk();
        $this->assertSame(['partly_paid', '70.00'], [$this->bills()[$older['number']]['status'], $this->bills()[$older['number']]['open']]);
        $this->assertSame(0, SupplierAllocation::query()->where('credit_id', $paid['id'])->count());
        $deleted = DB::table('audit_logs')->where('action', 'supplier_allocation.deleted')->where('old_values->credit_id', $paid['id'])->first();
        $this->assertSame('70.00', json_decode($deleted->old_values, true)['amount']);
        $this->assertSame(['reason' => 'payment_voided'], json_decode($deleted->context, true));
        // The advance and the refund are untouched by the void.
        $this->assertSame(1, SupplierAllocation::query()->where('credit_id', $advance['id'])->count());
    }

    public function test_apply_credit_unapply_permissions_and_tenant_isolation(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        ['admin' => $rivalAdmin, 'organization' => $rival, 'branch' => $rivalBranch] = $this->provisionTenant('Rival');
        $supplier = $this->supplier($org);
        $variant = $this->stockedVariant($org);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $a = $this->bill($supplier->id, $store, $variant->id, '100', '2026-10-01', '2026-10-31');
        $b = $this->bill($supplier->id, $store, $variant->id, '80', '2026-11-01', '2026-12-01');
        $advance = $this->pay($supplier->id, $branch->id, '100', '2026-11-20', ['auto_allocate' => false])->assertCreated()->json('data');
        $credit = ['credit_type' => 'payment', 'credit_id' => $advance['id']];

        // Apply part of the advance to a bill.
        $applied = $this->applyCredit($supplier->id, $credit + ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $a['id'], 'amount' => '60']]])
            ->assertCreated()->assertJsonPath('data.0.amount', '60.00')->assertJsonPath('data.0.allocated_on', '2026-11-20')->json('data.0');
        $this->assertSame(['partly_paid', '40.00'], [$this->bills()[$a['number']]['status'], $this->bills()[$a['number']]['open']]);
        $read = $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations")->assertOk()->json('data');
        $this->assertSame('40.00', $read['advance']);
        $this->assertSame(['payment', '100.00', '60.00', '40.00'], [$read['credits'][0]['type'], $read['credits'][0]['amount'], $read['credits'][0]['allocated'], $read['credits'][0]['unallocated']]);
        $this->assertSame([$applied['id'], 'goods_receipt', $a['number'], '2026-10-31', '60.00'], array_values(array_intersect_key($read['credits'][0]['allocations'][0], array_flip(['id', 'debit_type', 'number', 'due_date', 'amount']))));

        // Over-allocation: past the bill's open amount, past the credit's unallocated amount.
        $this->applyCredit($supplier->id, $credit + ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $a['id'], 'amount' => '50']]])
            ->assertUnprocessable()->assertJsonPath('error.details', ['allocations.0.amount' => ["More than the bill's open amount (40.00)."]]);
        $this->applyCredit($supplier->id, $credit + ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $b['id'], 'amount' => '45']]])
            ->assertUnprocessable()->assertJsonStructure(['error' => ['details' => ['allocations.0.amount']]]);
        $this->postJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations", $credit + ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $b['id'], 'amount' => '5']]])
            ->assertStatus(428);
        $this->applyCredit($supplier->id, ['credit_type' => 'payment', 'credit_id' => (string) Str::uuid(), 'allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $b['id'], 'amount' => '5']]])
            ->assertUnprocessable()->assertJsonStructure(['error' => ['details' => ['credit_id']]]);

        // Another organization's documents are invisible: its bill cannot be paid, its allocation not removed.
        $this->actingAsUser($rivalAdmin);
        $rivalSupplier = $this->supplier($rival, 'Rival Foods');
        $rivalBill = $this->bill($rivalSupplier->id, $this->mainStoreId($rival), $this->stockedVariant($rival)->id, '10', '2026-11-01');
        $this->assertSame([$rivalBill['number']], array_keys($this->bills()));
        $this->applyCredit($supplier->id, $credit + ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $b['id'], 'amount' => '5']]])->assertNotFound();
        $this->deleteJson("/api/v1/purchasing/supplier-allocations/{$applied['id']}")->assertNotFound();
        $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations")->assertNotFound();
        $this->pay($rivalSupplier->id, $rivalBranch->id, '5', '2026-11-20', ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $a['id'], 'amount' => '5']]])
            ->assertUnprocessable()->assertJsonStructure(['error' => ['details' => ['allocations.0.debit_id']]]);
        $this->actingAsUser($admin);
        $this->applyCredit($supplier->id, $credit + ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $rivalBill['id'], 'amount' => '5']]])
            ->assertUnprocessable()->assertJsonStructure(['error' => ['details' => ['allocations.0.debit_id']]]);

        // Permissions: viewing needs purchases.view, applying / unapplying purchases.pay.
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $this->actingAsUser($cashier);
        $this->getJson('/api/v1/purchasing/supplier-bills')->assertForbidden();
        $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations")->assertForbidden();
        $this->applyCredit($supplier->id, $credit + ['allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $b['id'], 'amount' => '5']]])->assertForbidden();
        $this->deleteJson("/api/v1/purchasing/supplier-allocations/{$applied['id']}")->assertForbidden();

        // Unapply: the bill re-opens, the advance is whole again (audited).
        $this->actingAsUser($admin);
        $this->deleteJson("/api/v1/purchasing/supplier-allocations/{$applied['id']}")->assertNoContent();
        $this->assertSame(['open', '100.00'], [$this->bills()[$a['number']]['status'], $this->bills()[$a['number']]['open']]);
        $this->assertSame('100.00', $this->getJson("/api/v1/purchasing/suppliers/{$supplier->id}/allocations")->json('data.advance'));
        $audit = DB::table('audit_logs')->where('action', 'supplier_allocation.deleted')->where('subject_id', $applied['id'])->first();
        $this->assertSame(['reason' => 'unapplied'], json_decode($audit->context, true));
        $this->assertSame($admin->id, $audit->user_id);
        $this->deleteJson("/api/v1/purchasing/supplier-allocations/{$applied['id']}")->assertNotFound();
    }

    public function test_a_concurrent_allocation_waits_for_the_supplier_lock_and_a_double_allocation_is_refused(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            $this->markTestSkipped('Advisory locks require PostgreSQL.');
        }
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $supplier = $this->supplier($org);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $bill = $this->bill($supplier->id, $store, $this->stockedVariant($org)->id, '100', '2026-11-01');
        $first = $this->pay($supplier->id, $branch->id, '100', '2026-11-20', ['auto_allocate' => false])->assertCreated()->json('data');
        $second = $this->pay($supplier->id, $branch->id, '100', '2026-11-20', ['auto_allocate' => false])->assertCreated()->json('data');
        $lines = [['debit_type' => 'goods_receipt', 'debit_id' => $bill['id'], 'amount' => '100']];

        // The first application holds the supplier's allocation lock until its transaction ends:
        // a competing request (a second connection) cannot take it meanwhile.
        DB::beginTransaction();
        $this->inTenant($org, fn () => app(ApplySupplierCredit::class)->apply($admin, $supplier->id, ['credit_type' => 'payment', 'credit_id' => $first['id'], 'allocations' => $lines]));
        config(['database.connections.pgsql_second' => config('database.connections.pgsql')]);
        $other = DB::connection('pgsql_second');
        $other->statement("SET lock_timeout = '300ms'");
        try {
            $other->transaction(fn () => $other->select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ['supplier-allocations:'.$supplier->id]));
            $this->fail('The supplier allocation lock should be held by the first application.');
        } catch (QueryException $e) {
            $this->assertSame('55P03', $e->getCode()); // lock_not_available
        } finally {
            DB::disconnect('pgsql_second');
        }
        DB::commit();

        // Once it is done, the second sees the bill paid and is refused.
        $this->applyCredit($supplier->id, ['credit_type' => 'payment', 'credit_id' => $second['id'], 'allocations' => $lines])
            ->assertUnprocessable()->assertJsonPath('error.details', ['allocations.0.amount' => ["More than the bill's open amount (0.00)."]]);
        $this->assertSame('100.00', SupplierAllocation::query()->where('debit_id', $bill['id'])->sum('amount'));
    }

    public function test_bills_list_filters_statuses_and_branch_scope_statement_section_and_opening_balances(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $north = $this->createBranch($org, 'NORTH');
        $northStore = $this->inTenant($org, fn () => DB::table('stores')->where('branch_id', $north->id)->value('id'));
        $pran = $this->supplier($org, 'Pran', ['opening_balance' => '25']);
        $akij = $this->supplier($org, 'Akij', ['opening_balance' => '-40']);
        $variant = $this->stockedVariant($org);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $overdue = $this->bill($pran->id, $store, $variant->id, '100', '2026-10-01', '2026-11-01');
        $soon = $this->bill($pran->id, $store, $variant->id, '60', '2026-11-10', '2026-11-25');
        $later = $this->bill($pran->id, $northStore, $variant->id, '70', '2026-11-15', '2026-12-15');
        $akijBill = $this->bill($akij->id, $store, $variant->id, '30', '2026-11-19');                 // due 12-19 (terms 30)
        // Akij's opening advance (−40) pays its bill once applied; Pran's opening balance is a bill.
        $this->applyCredit($akij->id, ['credit_type' => 'opening_balance', 'credit_id' => null, 'allocations' => [['debit_type' => 'goods_receipt', 'debit_id' => $akijBill['id'], 'amount' => '30']]])
            ->assertCreated();

        $numbers = fn (array $query) => array_keys($this->bills($query));
        // Open (default status), sorted by due date; the opening balance is due on the supplier's created day.
        $list = $this->getJson('/api/v1/purchasing/supplier-bills')->assertOk()->assertJsonPath('meta.pagination.total', 4)->json('data');
        $this->assertSame([$overdue['number'], 'Opening balance', $soon['number'], $later['number']], array_column($list, 'number'));
        $this->assertSame(['goods_receipt', 'opening_balance', 'goods_receipt', 'goods_receipt'], array_column($list, 'type'));
        $this->assertSame([19, 0, 0, 0], array_column($list, 'days_overdue'));
        $this->assertSame([null, '2026-11-20'], [$list[1]['id'], $list[1]['due_date']]);
        $this->assertSame([$overdue['number']], $numbers(['status' => 'open', 'due' => 'overdue']));
        $this->assertSame(['Opening balance', $soon['number']], $numbers(['status' => 'open', 'due' => 'this_week']));
        $this->assertSame([$akijBill['number']], $numbers(['status' => 'paid']));
        $this->assertSame('paid', $this->bills()[$akijBill['number']]['status']);
        $this->assertSame([$later['number']], $numbers(['branch_id' => $north->id]));
        $this->assertSame([$overdue['number'], 'Opening balance', $soon['number'], $later['number']], $numbers(['supplier_id' => $pran->id, 'status' => 'open']));
        $this->assertSame([$akijBill['number']], $numbers(['supplier_id' => $akij->id]));

        // A user of the main branch sees its bills only — not the north branch's, nor opening balances.
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]);
        $this->actingAsUser($manager);
        $this->assertSame([$overdue['number'], $soon['number'], $akijBill['number']], $numbers([]));
        $this->assertSame([], $numbers(['branch_id' => $north->id]));

        // Exports like other lists.
        $this->actingAsUser($admin);
        $this->get('/api/v1/purchasing/supplier-bills?status=all&export=csv')->assertOk();

        // The statement keeps its running balance and adds the bill-wise section and the advance.
        $statement = $this->getJson("/api/v1/purchasing/suppliers/{$pran->id}/statement")->assertOk()->json('data');
        $this->assertSame('255.00', $statement['closing_balance']);
        $this->assertSame([$overdue['number'], 'Opening balance', $soon['number'], $later['number']], array_column($statement['bills'], 'number'));
        $this->assertSame(['100.00', '25.00', '60.00', '70.00'], array_column($statement['bills'], 'open'));
        $this->assertSame('0.00', $statement['advance']);
        $akijStatement = $this->getJson("/api/v1/purchasing/suppliers/{$akij->id}/statement")->json('data');
        $this->assertSame(['-10.00', [], '10.00'], [$akijStatement['closing_balance'], $akijStatement['bills'], $akijStatement['advance']]);
        $this->assertSame('opening_balance', $this->getJson("/api/v1/purchasing/suppliers/{$akij->id}/allocations")->json('data.credits.0.type'));
    }

    public function test_the_backfill_settles_bills_oldest_due_first_once(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $supplier = $this->supplier($org, 'Pran', ['opening_balance' => '50']); // due today (created today)
        $variant = $this->stockedVariant($org);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $a = $this->bill($supplier->id, $store, $variant->id, '100', '2026-09-01', '2026-10-31');
        $b = $this->bill($supplier->id, $store, $variant->id, '200', '2026-10-20', '2026-11-15');
        $p1 = $this->pay($supplier->id, $branch->id, '120', '2026-10-26', ['auto_allocate' => false])->assertCreated()->json('data');
        $p2 = $this->pay($supplier->id, $branch->id, '150', '2026-11-10', ['auto_allocate' => false])->assertCreated()->json('data');
        $this->assertSame(0, SupplierAllocation::query()->count());

        $this->assertSame(3, app(BackfillSupplierAllocations::class)->run());
        $rows = DB::table('supplier_allocations')->orderBy('allocated_on')->orderBy('amount')->get()
            ->map(fn ($r) => [$r->credit_id, $r->debit_id, (string) $r->amount, (string) $r->allocated_on, $r->created_by])->all();
        $this->assertSame([
            [$p1['id'], $b['id'], '20.00', '2026-10-26', null],
            [$p1['id'], $a['id'], '100.00', '2026-10-26', null],
            [$p2['id'], $b['id'], '150.00', '2026-11-10', null],
        ], $rows);
        $bills = $this->bills();
        $this->assertSame(['paid', 'partly_paid', 'open'], [$bills[$a['number']]['status'], $bills[$b['number']]['status'], $bills['Opening balance']['status']]);
        $audit = DB::table('audit_logs')->where('action', 'supplier_allocation.backfilled')->first();
        $this->assertEquals([$supplier->id, null, ['allocations' => 3, 'amount' => '270.00']], [$audit->subject_id, $audit->user_id, json_decode($audit->new_values, true)]);

        // Idempotent: nothing left to match.
        $this->assertSame(0, app(BackfillSupplierAllocations::class)->run());
        $this->assertSame(3, SupplierAllocation::query()->count());
        $this->assertSame(1, DB::table('audit_logs')->where('action', 'supplier_allocation.backfilled')->count());
        // The balance is untouched: 50 + 300 − 270.
        $this->assertSame('80.00', $this->inTenant($org, fn () => app(SupplierAccount::class)->balances([$supplier->id])[$supplier->id]));
        $this->assertSame([$b['number'] => '30.00', 'Opening balance' => '50.00'], array_map(fn (array $bill) => $bill['open'], $this->bills(['status' => 'open'])));
    }
}
