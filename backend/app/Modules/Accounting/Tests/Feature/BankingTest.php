<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Infrastructure\Models\Account;
use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * ACC2 §1: money accounts, money transfers and bank reconciliation.
 */
class BankingTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    public function test_money_accounts_are_asset_accounts_with_masked_bank_details(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $tree = collect($this->getJson('/api/v1/accounting/accounts')->assertOk()->json('data'))->keyBy('code');
        foreach (['1010', '1020', '1030', '1040', '1050'] as $code) {
            $this->assertTrue($tree[$code]['is_money'], "{$code} is a money account");
        }
        $this->assertFalse($tree['1100']['is_money']);
        $this->assertFalse($tree['6010']['is_money']);

        $city = $this->postJson('/api/v1/accounting/accounts', [
            'code' => '1041', 'name' => 'City Bank 1234', 'type' => 'asset', 'parent_id' => $tree['1040']['id'],
            'is_money' => true, 'bank_name' => 'City Bank', 'account_number' => '0012-3456-1234', 'bank_branch' => 'Gulshan',
        ])->assertCreated()
            ->assertJsonPath('data.is_money', true)
            ->assertJsonPath('data.bank_name', 'City Bank')
            ->assertJsonPath('data.account_number', '**********1234')
            ->assertJsonPath('data.bank_branch', 'Gulshan')
            ->json('data');
        $this->assertSame('0012-3456-1234', DB::table('accounts')->where('id', $city['id'])->value('account_number'));
        $child = collect($this->getJson('/api/v1/accounting/accounts')->json('data'))->firstWhere('code', '1040')['children'][0];
        $this->assertSame(['1041', true, '**********1234', 'City Bank'], [$child['code'], $child['is_money'], $child['account_number'], $child['bank_name']]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'accounting.account_created', 'subject_id' => $city['id']]);
        $this->assertStringNotContainsString('0012-3456-1234', (string) DB::table('audit_logs')->where('subject_id', $city['id'])->value('new_values'));

        // Asset accounts only.
        $this->postJson('/api/v1/accounting/accounts', ['code' => '6100', 'name' => 'Rent', 'type' => 'expense', 'is_money' => true])
            ->assertStatus(422)->assertJsonValidationErrors('is_money', 'error.details');
        $this->postJson('/api/v1/accounting/accounts', ['code' => '2300', 'name' => 'Loan', 'type' => 'liability', 'bank_name' => 'City Bank'])
            ->assertStatus(422)->assertJsonValidationErrors('is_money', 'error.details');
        $this->postJson('/api/v1/accounting/accounts', ['code' => '1042', 'name' => 'Too long', 'type' => 'asset', 'account_number' => str_repeat('9', 41)])
            ->assertStatus(422)->assertJsonValidationErrors('account_number', 'error.details');
        $this->patchJson("/api/v1/accounting/accounts/{$city['id']}", ['type' => 'expense', 'parent_id' => null])
            ->assertStatus(422)->assertJsonValidationErrors('is_money', 'error.details');

        // Edited; the default chart's money accounts stay money accounts.
        $this->patchJson("/api/v1/accounting/accounts/{$city['id']}", ['is_money' => false, 'bank_name' => '', 'account_number' => null, 'bank_branch' => null])
            ->assertOk()->assertJsonPath('data.is_money', false)->assertJsonPath('data.bank_name', null)->assertJsonPath('data.account_number', null);
        $this->patchJson("/api/v1/accounting/accounts/{$tree['1040']['id']}", ['is_money' => false])->assertStatus(422)->assertJsonPath('error.code', 'ACCOUNT_SYSTEM');
        $this->patchJson("/api/v1/accounting/accounts/{$tree['1040']['id']}", ['bank_name' => 'Dutch-Bangla Bank', 'account_number' => '777'])
            ->assertOk()->assertJsonPath('data.account_number', '777')->assertJsonPath('data.is_money', true);
        $this->assertSame(1, Account::query()->where('organization_id', $org->id)->where('code', '1041')->count());
    }

    public function test_transfers_post_one_manual_journal_with_an_optional_fee(): void
    {
        ['admin' => $admin, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $charges = $this->postJson('/api/v1/accounting/accounts', ['code' => '6040', 'name' => 'Bank charges', 'type' => 'expense'])->json('data.id');

        // Card settlement → bank, the bank keeps a fee.
        $key = (string) Str::uuid();
        $body = ['date' => '2026-11-10', 'from_account_id' => $ids['1020'], 'to_account_id' => $ids['1040'], 'amount' => '975.00',
            'branch_id' => $branch->id, 'memo' => 'Card settlement 10 Nov', 'fee_amount' => '25', 'fee_account_id' => $charges];
        $journal = $this->postJson('/api/v1/accounting/transfers', $body, ['Idempotency-Key' => $key])->assertCreated()
            ->assertJsonPath('data.kind', 'manual')
            ->assertJsonPath('data.source.type', 'transfer')
            ->assertJsonPath('data.memo', 'Card settlement 10 Nov')
            ->assertJsonPath('data.total', '1000.00')
            ->assertJsonPath('data.can_reverse', true)
            ->json('data');
        $this->assertSame(
            [['1040', '975.00', '0.00'], ['1020', '0.00', '975.00'], ['6040', '25.00', '0.00'], ['1020', '0.00', '25.00']],
            array_map(fn (array $l) => [$l['account']['code'], $l['debit'], $l['credit']], $journal['lines']),
        );
        $this->assertSame([$branch->id], array_values(array_unique(array_column($journal['lines'], 'branch_id'))));
        $this->assertDatabaseHas('audit_logs', ['action' => 'accounting.money_transferred', 'subject_id' => $journal['id']]);

        // A replay with the same key returns the same journal.
        $this->postJson('/api/v1/accounting/transfers', $body, ['Idempotency-Key' => $key])->assertCreated()->assertJsonPath('data.id', $journal['id']);
        $this->assertSame(1, Journal::query()->count());

        // Cash transfers → bank (a deposit), no fee; bank → cash in hand.
        $this->transfer(['date' => '2026-11-11', 'from_account_id' => $ids['1050'], 'to_account_id' => $ids['1040'], 'amount' => 5000, 'memo' => 'Deposit'])
            ->assertCreated()->assertJsonCount(2, 'data.lines');
        $this->transfer(['date' => '2026-11-12', 'from_account_id' => $ids['1040'], 'to_account_id' => $ids['1010'], 'amount' => '1500.5', 'memo' => 'Petty cash'])
            ->assertCreated()->assertJsonPath('data.lines.0.debit', '1500.50');
        $this->getJson("/api/v1/accounting/ledger/{$ids['1040']}?date_from=2026-11-01&date_to=2026-11-30")->assertJsonPath('data.closing_balance', '4474.50');

        // Validation.
        $ok = ['date' => '2026-11-12', 'from_account_id' => $ids['1010'], 'to_account_id' => $ids['1040'], 'amount' => '10', 'memo' => 'x'];
        $this->transfer(['to_account_id' => $ids['1010']] + $ok)->assertStatus(422)->assertJsonValidationErrors('to_account_id', 'error.details');
        $this->transfer(['from_account_id' => $ids['1100']] + $ok)->assertStatus(422)->assertJsonValidationErrors('from_account_id', 'error.details');
        $this->transfer(['to_account_id' => $charges] + $ok)->assertStatus(422)->assertJsonValidationErrors('to_account_id', 'error.details');
        $this->transfer(['amount' => '0'] + $ok)->assertStatus(422)->assertJsonValidationErrors('amount', 'error.details');
        $this->transfer(['amount' => '-5'] + $ok)->assertStatus(422)->assertJsonValidationErrors('amount', 'error.details');
        $this->transfer(['amount' => '1.005'] + $ok)->assertStatus(422)->assertJsonValidationErrors('amount', 'error.details');
        $this->transfer(['fee_amount' => '5'] + $ok)->assertStatus(422)->assertJsonValidationErrors('fee_account_id', 'error.details');
        $this->transfer(['fee_amount' => '5', 'fee_account_id' => $ids['1030']] + $ok)->assertStatus(422)->assertJsonValidationErrors('fee_account_id', 'error.details');
        $this->transfer(array_diff_key($ok, ['memo' => 1]))->assertStatus(422)->assertJsonValidationErrors('memo', 'error.details');
        $this->transfer(['fee_amount' => '0', 'fee_account_id' => null] + $ok)->assertCreated()->assertJsonCount(2, 'data.lines');
        $closed = $this->postJson('/api/v1/accounting/accounts', ['code' => '1043', 'name' => 'Closed bank', 'type' => 'asset', 'is_money' => true, 'is_active' => false])->json('data.id');
        $this->transfer(['to_account_id' => $closed] + $ok)->assertStatus(422)->assertJsonPath('error.code', 'ACCOUNT_INACTIVE');
        $this->postJson('/api/v1/accounting/transfers', $ok)->assertStatus(428);
        $this->assertSame(4, Journal::query()->count());
    }

    public function test_the_reconciliation_cycle_open_tick_finish_continue_and_undo(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $bank = $ids['1040'];
        $this->transfer(['date' => '2026-11-01', 'from_account_id' => $ids['1010'], 'to_account_id' => $bank, 'amount' => '1000', 'memo' => 'Deposit 1']);
        $this->transfer(['date' => '2026-11-05', 'from_account_id' => $bank, 'to_account_id' => $ids['1010'], 'amount' => '200', 'memo' => 'Withdrawal']);
        $this->transfer(['date' => '2026-11-20', 'from_account_id' => $ids['1010'], 'to_account_id' => $bank, 'amount' => '500', 'memo' => 'Deposit 2']);
        $lineIds = DB::table('journal_lines as l')->join('journals as j', 'j.id', '=', 'l.journal_id')->where('l.account_id', $bank)
            ->orderBy('j.date')->pluck('l.id')->all();

        $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $ids['1100'], 'statement_date' => '2026-11-10', 'statement_balance' => '800'])
            ->assertStatus(422)->assertJsonValidationErrors('account_id', 'error.details');
        $first = $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $bank, 'statement_date' => '2026-11-10', 'statement_balance' => '800'])
            ->assertCreated()
            ->assertJsonPath('data.status', 'draft')
            ->assertJsonPath('data.account.code', '1040')
            ->assertJsonPath('data.statement_balance', '800.00')
            ->assertJsonPath('data.opening_balance', '0.00')
            ->assertJsonPath('data.cleared_balance', '0.00')
            ->assertJsonPath('data.difference', '800.00')
            ->assertJsonCount(2, 'data.candidates')
            ->assertJsonPath('data.candidates.0.id', $lineIds[0])
            ->assertJsonPath('data.candidates.0.debit', '1000.00')
            ->assertJsonPath('data.candidates.0.ticked', false)
            ->assertJsonPath('data.candidates.0.journal_number', 'JV-000001')
            ->assertJsonPath('data.candidates.0.source.type', 'transfer')
            ->assertJsonPath('data.candidates.1.credit', '200.00')
            ->json('data.id');
        $this->assertDatabaseHas('audit_logs', ['action' => 'accounting.reconciliation_opened', 'subject_id' => $first]);
        $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $bank, 'statement_date' => '2026-11-30', 'statement_balance' => '1'])
            ->assertStatus(409)->assertJsonPath('error.code', 'RECONCILIATION_OPEN');

        $this->postJson("/api/v1/accounting/reconciliations/{$first}/finish")->assertStatus(422)->assertJsonPath('error.code', 'RECONCILIATION_NOT_BALANCED');
        $this->putJson("/api/v1/accounting/reconciliations/{$first}/lines", ['journal_line_ids' => [$lineIds[0]]])->assertOk()
            ->assertJsonPath('data.cleared_balance', '1000.00')->assertJsonPath('data.difference', '-200.00')->assertJsonPath('data.candidates.0.ticked', true);
        $this->postJson("/api/v1/accounting/reconciliations/{$first}/finish")->assertStatus(422)->assertJsonPath('error.details.difference', '-200.00');
        $this->putJson("/api/v1/accounting/reconciliations/{$first}/lines", ['journal_line_ids' => [$lineIds[0], $lineIds[1]]])->assertOk()
            ->assertJsonPath('data.cleared_balance', '800.00')->assertJsonPath('data.difference', '0.00');
        $this->postJson("/api/v1/accounting/reconciliations/{$first}/finish")->assertOk()
            ->assertJsonPath('data.status', 'finished')->assertJsonPath('data.can_undo', true)->assertJsonPath('data.finished_by', $admin->name);
        $this->assertDatabaseHas('audit_logs', ['action' => 'accounting.reconciliation_finished', 'subject_id' => $first]);

        // Finished: read only; the ledger shows the reconciled lines.
        $this->patchJson("/api/v1/accounting/reconciliations/{$first}", ['statement_balance' => '1'])->assertStatus(422)->assertJsonPath('error.code', 'RECONCILIATION_FINISHED');
        $this->putJson("/api/v1/accounting/reconciliations/{$first}/lines", ['journal_line_ids' => []])->assertStatus(422)->assertJsonPath('error.code', 'RECONCILIATION_FINISHED');
        $this->deleteJson("/api/v1/accounting/reconciliations/{$first}")->assertStatus(422)->assertJsonPath('error.code', 'RECONCILIATION_FINISHED');
        $ledger = $this->getJson("/api/v1/accounting/ledger/{$bank}?date_from=2026-11-01&date_to=2026-11-30")->json('data.lines');
        $this->assertSame([true, true, false], array_column($ledger, 'reconciled'));

        // The next one starts from the cleared balance.
        $second = $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $bank, 'statement_date' => '2026-11-30', 'statement_balance' => '1300'])
            ->assertCreated()->assertJsonPath('data.opening_balance', '800.00')->assertJsonPath('data.difference', '500.00')
            ->assertJsonCount(1, 'data.candidates')->assertJsonPath('data.candidates.0.id', $lineIds[2])->json('data.id');
        $this->putJson("/api/v1/accounting/reconciliations/{$second}/lines", ['journal_line_ids' => [$lineIds[2]]])->assertJsonPath('data.difference', '0.00');
        $this->postJson("/api/v1/accounting/reconciliations/{$second}/finish")->assertOk();
        $this->getJson("/api/v1/accounting/reconciliations/{$first}")->assertOk()
            ->assertJsonPath('data.opening_balance', '0.00')->assertJsonPath('data.cleared_balance', '800.00')->assertJsonPath('data.difference', '0.00')
            ->assertJsonPath('data.can_undo', false)->assertJsonCount(2, 'data.candidates')->assertJsonPath('data.candidates.1.ticked', true);
        $this->getJson("/api/v1/accounting/reconciliations/{$second}")->assertJsonPath('data.opening_balance', '800.00')->assertJsonPath('data.cleared_balance', '1300.00');
        $this->getJson("/api/v1/accounting/reconciliations?account_id={$bank}")->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.id', $second)->assertJsonPath('data.0.statement_balance', '1300.00')->assertJsonPath('data.1.status', 'finished');
        $this->getJson("/api/v1/accounting/reconciliations?account_id={$ids['1010']}")->assertJsonCount(0, 'data');

        // Undo: the latest only; it returns to draft and can then be deleted.
        $this->postJson("/api/v1/accounting/reconciliations/{$first}/undo")->assertStatus(422)->assertJsonPath('error.code', 'RECONCILIATION_NOT_LATEST');
        $this->postJson("/api/v1/accounting/reconciliations/{$second}/undo")->assertOk()
            ->assertJsonPath('data.status', 'draft')->assertJsonPath('data.finished_at', null)->assertJsonPath('data.opening_balance', '800.00')
            ->assertJsonPath('data.candidates.0.ticked', true);
        $this->assertDatabaseHas('audit_logs', ['action' => 'accounting.reconciliation_undone', 'subject_id' => $second]);
        $this->postJson("/api/v1/accounting/reconciliations/{$second}/undo")->assertStatus(422)->assertJsonPath('error.code', 'RECONCILIATION_NOT_FINISHED');
        $this->postJson("/api/v1/accounting/reconciliations/{$first}/undo")->assertStatus(409)->assertJsonPath('error.code', 'RECONCILIATION_OPEN');
        $this->deleteJson("/api/v1/accounting/reconciliations/{$second}")->assertNoContent();
        $this->assertDatabaseMissing('bank_reconciliations', ['id' => $second]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'accounting.reconciliation_deleted', 'subject_id' => $second]);
        $this->assertSame([true, true, false], array_column($this->getJson("/api/v1/accounting/ledger/{$bank}?date_from=2026-11-01&date_to=2026-11-30")->json('data.lines'), 'reconciled'));

        // Now the first is the latest again.
        $this->postJson("/api/v1/accounting/reconciliations/{$first}/undo")->assertOk()->assertJsonPath('data.status', 'draft');
        $this->assertSame([false, false, false], array_column($this->getJson("/api/v1/accounting/ledger/{$bank}?date_from=2026-11-01&date_to=2026-11-30")->json('data.lines'), 'reconciled'));
    }

    public function test_a_line_is_reconciled_once_and_only_lines_of_the_draft_can_be_ticked(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $bank = $ids['1040'];
        $in = $this->transfer(['date' => '2026-11-01', 'from_account_id' => $ids['1010'], 'to_account_id' => $bank, 'amount' => '300', 'memo' => 'In'])->json('data.lines.0.id');
        $late = $this->transfer(['date' => '2026-11-15', 'from_account_id' => $ids['1010'], 'to_account_id' => $bank, 'amount' => '50', 'memo' => 'Late'])->json('data.lines.0.id');
        $cashLine = DB::table('journal_lines')->where('account_id', $ids['1010'])->value('id');

        $r = $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $bank, 'statement_date' => '2026-11-30', 'statement_balance' => '350'])->json('data.id');
        $this->putJson("/api/v1/accounting/reconciliations/{$r}/lines", ['journal_line_ids' => [$cashLine]])->assertStatus(422)->assertJsonValidationErrors('journal_line_ids', 'error.details');
        $this->putJson("/api/v1/accounting/reconciliations/{$r}/lines", ['journal_line_ids' => [(string) Str::uuid()]])->assertStatus(422);
        $this->putJson("/api/v1/accounting/reconciliations/{$r}/lines", ['journal_line_ids' => [$in, $late, $in]])->assertOk()->assertJsonPath('data.difference', '0.00');

        // An earlier statement date unticks the later line, and it is no longer a candidate.
        $this->patchJson("/api/v1/accounting/reconciliations/{$r}", ['statement_date' => '2026-11-10', 'statement_balance' => '300'])->assertOk()
            ->assertJsonCount(1, 'data.candidates')->assertJsonPath('data.cleared_balance', '300.00')->assertJsonPath('data.difference', '0.00');
        $this->assertDatabaseHas('audit_logs', ['action' => 'accounting.reconciliation_updated', 'subject_id' => $r]);
        $this->putJson("/api/v1/accounting/reconciliations/{$r}/lines", ['journal_line_ids' => [$in, $late]])->assertStatus(422)->assertJsonValidationErrors('journal_line_ids', 'error.details');
        $this->postJson("/api/v1/accounting/reconciliations/{$r}/finish")->assertOk();

        // The reconciled line cannot be ticked again; a reversed journal's lines stay reconcilable.
        $next = $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $bank, 'statement_date' => '2026-11-30', 'statement_balance' => '350'])
            ->assertJsonCount(1, 'data.candidates')->json('data.id');
        $this->putJson("/api/v1/accounting/reconciliations/{$next}/lines", ['journal_line_ids' => [$in, $late]])->assertStatus(422)->assertJsonValidationErrors('journal_line_ids', 'error.details');
        $journalId = DB::table('journal_lines')->where('id', $late)->value('journal_id');
        $this->postJson("/api/v1/accounting/journals/{$journalId}/reverse", ['date' => '2026-11-16'], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
        $this->getJson("/api/v1/accounting/reconciliations/{$next}")->assertJsonCount(2, 'data.candidates')->assertJsonPath('data.candidates.1.credit', '50.00');

        $this->expectException(QueryException::class);
        DB::table('bank_reconciliation_lines')->insert(['id' => (string) Str::uuid7(), 'bank_reconciliation_id' => $next, 'journal_line_id' => $in]);
    }

    public function test_reconciliations_and_transfers_are_isolated_and_follow_permissions(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $this->transfer(['date' => '2026-11-01', 'from_account_id' => $ids['1010'], 'to_account_id' => $ids['1040'], 'amount' => '300', 'memo' => 'In']);
        $r = $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $ids['1040'], 'statement_date' => '2026-11-30', 'statement_balance' => '300'])->json('data.id');
        $body = ['date' => '2026-11-02', 'from_account_id' => $ids['1010'], 'to_account_id' => $ids['1040'], 'amount' => '5', 'memo' => 'x'];

        // Another organization.
        ['admin' => $otherAdmin] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($otherAdmin);
        $theirs = collect($this->getJson('/api/v1/accounting/accounts')->json('data'))->keyBy('code');
        $this->getJson('/api/v1/accounting/reconciliations')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/v1/accounting/reconciliations/{$r}")->assertNotFound();
        $this->putJson("/api/v1/accounting/reconciliations/{$r}/lines", ['journal_line_ids' => []])->assertNotFound();
        $this->postJson("/api/v1/accounting/reconciliations/{$r}/finish")->assertNotFound();
        $this->deleteJson("/api/v1/accounting/reconciliations/{$r}")->assertNotFound();
        $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $ids['1040'], 'statement_date' => '2026-11-30', 'statement_balance' => '0'])
            ->assertStatus(422)->assertJsonValidationErrors('account_id', 'error.details');
        $this->transfer($body)->assertStatus(422)->assertJsonValidationErrors('from_account_id', 'error.details');
        $this->transfer(['from_account_id' => $theirs['1010']['id'], 'to_account_id' => $theirs['1040']['id'], 'branch_id' => $branch->id] + $body)
            ->assertStatus(422)->assertJsonValidationErrors('branch_id', 'error.details');
        $theirR = $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $theirs['1040']['id'], 'statement_date' => '2026-11-30', 'statement_balance' => '0'])
            ->assertCreated()->assertJsonCount(0, 'data.candidates')->json('data.id');
        $this->assertNotSame($r, $theirR);

        // Roles: the cashier has no books; the branch manager reads them but neither transfers nor
        // reconciles (reconciliation needs every branch); the accountant transfers.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]));
        $this->transfer($body)->assertForbidden();
        $this->getJson('/api/v1/accounting/reconciliations')->assertForbidden();

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]));
        $this->transfer($body)->assertForbidden();
        $this->getJson('/api/v1/accounting/reconciliations')->assertForbidden();
        $this->getJson("/api/v1/accounting/reconciliations/{$r}")->assertForbidden();
        $this->postJson("/api/v1/accounting/reconciliations/{$r}/finish")->assertForbidden();

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]));
        $this->transfer(['branch_id' => $branch->id] + $body)->assertCreated();
        $this->getJson("/api/v1/accounting/reconciliations/{$r}")->assertForbidden();

        $this->actingAsUser($admin);
        $this->postJson("/api/v1/accounting/reconciliations/{$r}/finish")->assertStatus(422)->assertJsonPath('error.code', 'RECONCILIATION_NOT_BALANCED');
    }

    /**
     * @return array<string, string> code => account id
     */
    private function accountIds(): array
    {
        $this->getJson('/api/v1/accounting/accounts')->assertOk();

        return Account::query()->pluck('id', 'code')->all();
    }

    private function transfer(array $body): TestResponse
    {
        return $this->postJson('/api/v1/accounting/transfers', $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }
}
