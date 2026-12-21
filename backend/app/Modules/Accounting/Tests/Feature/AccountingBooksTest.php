<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Accounting\Infrastructure\Models\Account;
use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Database\Seeders\DemoAccountingSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use LogicException;
use Tests\TestCase;

/**
 * ACC1 §1–§2: chart of accounts, manual / reversing / opening journals, the integrity rules
 * (balanced in code and by the deferred trigger, append-only), ledger, accounting reports,
 * settings, permissions and tenant isolation.
 */
class AccountingBooksTest extends TestCase
{
    use InteractsWithTenancy, ReadsExports, RefreshDatabase;

    public function test_the_default_chart_is_seeded_once_on_first_use_with_the_settings(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $this->assertSame(0, DB::table('accounts')->where('organization_id', $org->id)->count());

        $tree = $this->getJson('/api/v1/accounting/accounts')->assertOk()->json('data');
        $this->getJson('/api/v1/accounting/accounts')->assertOk();

        $this->assertSame(count(SystemAccount::DEFAULT_CHART), DB::table('accounts')->where('organization_id', $org->id)->count());
        $roots = array_filter(SystemAccount::DEFAULT_CHART, fn (array $a) => ! isset(SystemAccount::PARENTS[$a[2]]));
        $this->assertSame(array_map('strval', array_keys($roots)), array_map('strval', array_column($tree, 'code')));
        $this->assertSame(['6020', '6030', '6090', '6095'], array_column(collect($tree)->firstWhere('code', '6010')['children'], 'code'));
        $cash = collect($tree)->firstWhere('code', '1010');
        $this->assertSame(['Cash in hand', 'asset', 'cash', true, '0.00'], [$cash['name'], $cash['type'], $cash['system_key'], $cash['is_system'], $cash['balance']]);
        $this->assertSame(['liability', 'store_credit'], [collect($tree)->firstWhere('code', '2200')['type'], collect($tree)->firstWhere('code', '2200')['system_key']]);
        $this->assertSame('income', collect($tree)->firstWhere('code', '4020')['type']);

        $today = CarbonImmutable::now('Asia/Dhaka')->toDateString();
        $this->getJson('/api/v1/accounting/settings')->assertOk()
            ->assertJsonPath('data.fiscal_year_start_month', 7)
            ->assertJsonPath('data.posting_enabled', true)
            ->assertJsonPath('data.posted_from', $today);
    }

    public function test_accounts_can_be_added_edited_and_system_accounts_are_protected(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $tree = $this->getJson('/api/v1/accounting/accounts')->json('data');
        $expenses = collect($tree)->firstWhere('code', '6010');
        $cash = collect($tree)->firstWhere('code', '1010');

        $rent = $this->postJson('/api/v1/accounting/accounts', ['code' => '6100', 'name' => 'Shop rent', 'type' => 'expense', 'parent_id' => $expenses['id']])
            ->assertCreated()->assertJsonPath('data.is_system', false)->json('data');
        $this->postJson('/api/v1/accounting/accounts', ['code' => '6100', 'name' => 'Duplicate', 'type' => 'expense'])->assertStatus(422)->assertJsonValidationErrors('code', 'error.details');
        $this->postJson('/api/v1/accounting/accounts', ['code' => '6200', 'name' => 'Wrong parent', 'type' => 'expense', 'parent_id' => $cash['id']])
            ->assertStatus(422)->assertJsonValidationErrors('parent_id', 'error.details');
        $this->patchJson("/api/v1/accounting/accounts/{$expenses['id']}", ['parent_id' => $rent['id']])->assertStatus(422)->assertJsonValidationErrors('parent_id', 'error.details');

        $tree = $this->getJson('/api/v1/accounting/accounts')->json('data');
        $this->assertSame('6100', collect(collect($tree)->firstWhere('code', '6010')['children'])->last()['code']);

        // System accounts: renamed yes; retyped, deactivated or deleted no.
        $this->patchJson("/api/v1/accounting/accounts/{$cash['id']}", ['name' => 'Cash at the counter'])->assertOk()->assertJsonPath('data.name', 'Cash at the counter');
        $this->patchJson("/api/v1/accounting/accounts/{$cash['id']}", ['type' => 'expense'])->assertStatus(422)->assertJsonPath('error.code', 'ACCOUNT_SYSTEM');
        $this->patchJson("/api/v1/accounting/accounts/{$cash['id']}", ['is_active' => false])->assertStatus(422)->assertJsonPath('error.code', 'ACCOUNT_SYSTEM');
        $this->deleteJson("/api/v1/accounting/accounts/{$cash['id']}")->assertStatus(422)->assertJsonPath('error.code', 'ACCOUNT_SYSTEM');

        // A used account is not retyped or deleted; an unused one is deleted.
        $this->journal(['date' => '2026-11-01', 'memo' => 'Rent', 'lines' => [['account_id' => $rent['id'], 'debit' => '5000'], ['account_id' => $cash['id'], 'credit' => '5000']]])->assertCreated();
        $this->patchJson("/api/v1/accounting/accounts/{$rent['id']}", ['type' => 'asset', 'parent_id' => null])->assertStatus(422)->assertJsonPath('error.code', 'ACCOUNT_IN_USE');
        $this->deleteJson("/api/v1/accounting/accounts/{$rent['id']}")->assertStatus(422)->assertJsonPath('error.code', 'ACCOUNT_IN_USE');
        $spare = $this->postJson('/api/v1/accounting/accounts', ['code' => '6900', 'name' => 'Spare', 'type' => 'expense'])->json('data.id');
        $this->deleteJson("/api/v1/accounting/accounts/{$spare}")->assertNoContent();
        $this->assertDatabaseMissing('accounts', ['id' => $spare]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'accounting.account_created', 'subject_id' => $rent['id']]);
    }

    public function test_manual_journals_must_balance_and_use_active_accounts(): void
    {
        ['admin' => $admin, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();

        $journal = $this->journal([
            'date' => '2026-11-10', 'memo' => 'Owner put money in', 'branch_id' => $branch->id,
            'lines' => [
                ['account_id' => $ids['1040'], 'debit' => '100000.00', 'description' => 'Deposit'],
                ['account_id' => $ids['3010'], 'credit' => 100000],
            ],
        ])->assertCreated()
            ->assertJsonPath('data.number', 'JV-000001')
            ->assertJsonPath('data.kind', 'manual')
            ->assertJsonPath('data.total', '100000.00')
            ->assertJsonPath('data.can_reverse', true)
            ->assertJsonPath('data.lines.0.account.code', '1040')
            ->assertJsonPath('data.lines.0.debit', '100000.00')
            ->assertJsonPath('data.lines.0.branch_id', $branch->id)
            ->assertJsonPath('data.lines.1.credit', '100000.00')
            ->json('data');
        $this->assertDatabaseHas('audit_logs', ['action' => 'accounting.journal_posted', 'subject_id' => $journal['id']]);

        $this->journal(['date' => '2026-11-10', 'memo' => 'Off', 'lines' => [['account_id' => $ids['1010'], 'debit' => '10'], ['account_id' => $ids['4010'], 'credit' => '9.99']]])
            ->assertStatus(422)->assertJsonPath('error.code', 'JOURNAL_UNBALANCED');
        $this->journal(['date' => '2026-11-10', 'memo' => 'One line', 'lines' => [['account_id' => $ids['1010'], 'debit' => '10']]])
            ->assertStatus(422)->assertJsonValidationErrors('lines', 'error.details');
        $this->journal(['date' => '2026-11-10', 'memo' => 'Both', 'lines' => [['account_id' => $ids['1010'], 'debit' => '10', 'credit' => '10'], ['account_id' => $ids['4010'], 'credit' => '0']]])
            ->assertStatus(422);
        $this->journal(['date' => '2026-11-10', 'memo' => 'Fractions', 'lines' => [['account_id' => $ids['1010'], 'debit' => '10.001'], ['account_id' => $ids['4010'], 'credit' => '10.001']]])
            ->assertStatus(422)->assertJsonValidationErrors('lines.0.debit', 'error.details');

        $spare = $this->postJson('/api/v1/accounting/accounts', ['code' => '4091', 'name' => 'Old income', 'type' => 'income', 'is_active' => false])->json('data.id');
        $this->journal(['date' => '2026-11-10', 'memo' => 'Inactive', 'lines' => [['account_id' => $ids['1010'], 'debit' => '10'], ['account_id' => $spare, 'credit' => '10']]])
            ->assertStatus(422)->assertJsonPath('error.code', 'ACCOUNT_INACTIVE');

        $this->postJson('/api/v1/accounting/journals', ['date' => '2026-11-10', 'memo' => 'No key', 'lines' => []])->assertStatus(428);
        $this->assertSame(1, Journal::query()->count());
    }

    public function test_the_database_rejects_unbalanced_journals_and_changes(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $journalId = $this->journal(['date' => '2026-11-10', 'memo' => 'Sale', 'lines' => [['account_id' => $ids['1010'], 'debit' => '50'], ['account_id' => $ids['4010'], 'credit' => '50']]])->json('data.id');

        // The deferred constraint trigger (checked here with SET CONSTRAINTS … IMMEDIATE, else at commit).
        $unbalanced = function (array $lines) use ($org): void {
            DB::transaction(function () use ($org, $lines) {
                $id = (string) Str::uuid7();
                DB::table('journals')->insert(['id' => $id, 'organization_id' => $org->id, 'number' => 'JV-X'.Str::random(4), 'date' => '2026-11-10', 'memo' => 'raw', 'kind' => 'manual', 'created_at' => now()]);
                foreach ($lines as $i => [$account, $debit, $credit]) {
                    DB::table('journal_lines')->insert(['id' => (string) Str::uuid7(), 'journal_id' => $id, 'organization_id' => $org->id, 'account_id' => $account, 'debit' => $debit, 'credit' => $credit, 'position' => $i]);
                }
                DB::statement('SET CONSTRAINTS journals_balanced, journal_lines_balanced IMMEDIATE');
            });
        };
        foreach ([
            [[$ids['1010'], '50.00', '0'], [$ids['4010'], '0', '49.99']], // debit ≠ credit
            [[$ids['1010'], '50.00', '0']],                                // one line
            [],                                                            // no lines
        ] as $lines) {
            try {
                $unbalanced($lines);
                $this->fail('An unbalanced journal was accepted.');
            } catch (QueryException $e) {
                $this->assertStringContainsString('is not balanced', $e->getMessage());
            }
        }
        // A line added later to a posted journal unbalances it too.
        try {
            DB::transaction(function () use ($org, $journalId, $ids) {
                DB::table('journal_lines')->insert(['id' => (string) Str::uuid7(), 'journal_id' => $journalId, 'organization_id' => $org->id, 'account_id' => $ids['1010'], 'debit' => '1.00', 'credit' => '0', 'position' => 9]);
                DB::statement('SET CONSTRAINTS journal_lines_balanced IMMEDIATE');
            });
            $this->fail('An extra line was accepted.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('is not balanced', $e->getMessage());
        }
        // A line with both or neither side, or a negative amount, fails its CHECK.
        foreach ([['10', '10'], ['0', '0'], ['-5', '0']] as [$debit, $credit]) {
            try {
                DB::transaction(fn () => DB::table('journal_lines')->insert(['id' => (string) Str::uuid7(), 'journal_id' => $journalId, 'organization_id' => $org->id, 'account_id' => $ids['1010'], 'debit' => $debit, 'credit' => $credit]));
                $this->fail('An invalid line was accepted.');
            } catch (QueryException $e) {
                $this->assertStringContainsString('journal_lines_amounts_check', $e->getMessage());
            }
        }

        // Append-only: no update or delete of journals or lines (model and trigger).
        $journal = Journal::query()->findOrFail($journalId);
        $this->assertThrows(fn () => $journal->update(['memo' => 'changed']), LogicException::class);
        $this->assertThrows(fn () => $journal->delete(), LogicException::class);
        foreach (['journals' => ['id', $journalId], 'journal_lines' => ['journal_id', $journalId]] as $table => [$column, $value]) {
            foreach (['update', 'delete'] as $operation) {
                try {
                    DB::transaction(fn () => $operation === 'update'
                        ? DB::table($table)->where($column, $value)->update($table === 'journals' ? ['memo' => 'x'] : ['description' => 'x'])
                        : DB::table($table)->where($column, $value)->delete());
                    $this->fail("{$table} {$operation} was accepted.");
                } catch (QueryException $e) {
                    $this->assertStringContainsString('append-only', $e->getMessage());
                }
            }
        }
        $this->assertSame(2, DB::table('journal_lines')->where('journal_id', $journalId)->count());
    }

    public function test_manual_journals_are_reversed_once_with_their_exact_opposite(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $journal = $this->journal(['date' => '2026-11-10', 'memo' => 'Wrong entry', 'lines' => [
            ['account_id' => $ids['6010'], 'debit' => '700'], ['account_id' => $ids['1020'], 'debit' => '300'], ['account_id' => $ids['1010'], 'credit' => '1000'],
        ]])->json('data');

        $reversal = $this->postJson("/api/v1/accounting/journals/{$journal['id']}/reverse", ['date' => '2026-11-12'], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertCreated()
            ->assertJsonPath('data.kind', 'reversal')
            ->assertJsonPath('data.date', '2026-11-12')
            ->assertJsonPath('data.memo', "Reversal of {$journal['number']}")
            ->assertJsonPath('data.reverses.id', $journal['id'])
            ->assertJsonPath('data.can_reverse', false)
            ->json('data');
        $this->assertSame(
            array_map(fn ($l) => [$l['account']['code'], $l['credit'], $l['debit']], $journal['lines']),
            array_map(fn ($l) => [$l['account']['code'], $l['debit'], $l['credit']], $reversal['lines']),
        );
        $this->getJson("/api/v1/accounting/journals/{$journal['id']}")->assertJsonPath('data.reversed_by.number', $reversal['number'])->assertJsonPath('data.can_reverse', false);

        $this->postJson("/api/v1/accounting/journals/{$journal['id']}/reverse", ['date' => '2026-11-12'], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertStatus(422)->assertJsonPath('error.code', 'JOURNAL_ALREADY_REVERSED');
        $this->postJson("/api/v1/accounting/journals/{$reversal['id']}/reverse", ['date' => '2026-11-12'], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertStatus(422)->assertJsonPath('error.code', 'JOURNAL_NOT_REVERSIBLE');

        // Net effect zero on every account.
        foreach ($this->getJson('/api/v1/accounting/accounts')->json('data') as $account) {
            $this->assertSame('0.00', $account['total_balance'], $account['code']);
        }
        $this->getJson('/api/v1/accounting/journals?kind=reversal')->assertJsonCount(1, 'data');
    }

    public function test_opening_balances_balance_against_opening_equity_and_are_replaced(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();

        $first = $this->opening(['date' => '2026-07-01', 'lines' => [
            ['account_id' => $ids['1010'], 'debit' => '1000'],
            ['account_id' => $ids['1200'], 'debit' => '500'],
            ['account_id' => $ids['2010'], 'credit' => '300'],
            ['account_id' => $ids['1040'], 'debit' => '0'],
        ]])->assertCreated()->assertJsonPath('data.kind', 'opening')->assertJsonCount(4, 'data.lines')->json('data');
        $equity = collect($first['lines'])->firstWhere('account.code', '3020');
        $this->assertSame(['0.00', '1200.00'], [$equity['debit'], $equity['credit']]);
        $this->getJson('/api/v1/accounting/opening-balances')->assertJsonPath('data.id', $first['id']);

        $second = $this->opening(['date' => '2026-07-01', 'lines' => [
            ['account_id' => $ids['1010'], 'debit' => '800'],
            ['account_id' => $ids['2010'], 'credit' => '1000'],
        ]])->assertCreated()->json('data');
        $equity = collect($second['lines'])->firstWhere('account.code', '3020');
        $this->assertSame(['200.00', '0.00'], [$equity['debit'], $equity['credit']]);
        $this->getJson('/api/v1/accounting/opening-balances')->assertJsonPath('data.id', $second['id']);
        $this->assertTrue(Journal::query()->where('reverses_journal_id', $first['id'])->exists());

        $balances = collect($this->getJson('/api/v1/accounting/accounts')->json('data'))->keyBy('code');
        $this->assertSame(['800.00', '0.00', '1000.00', '-200.00'], [$balances['1010']['balance'], $balances['1200']['balance'], $balances['2010']['balance'], $balances['3020']['balance']]);
    }

    public function test_the_ledger_has_an_opening_a_running_and_a_closing_balance(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $this->journal(['date' => '2026-10-31', 'memo' => 'Before', 'lines' => [['account_id' => $ids['1010'], 'debit' => '400'], ['account_id' => $ids['4010'], 'credit' => '400']]]);
        $this->journal(['date' => '2026-11-02', 'memo' => 'Sale', 'lines' => [['account_id' => $ids['1010'], 'debit' => '250.50'], ['account_id' => $ids['4010'], 'credit' => '250.50']]]);
        $this->journal(['date' => '2026-11-03', 'memo' => 'Rent', 'lines' => [['account_id' => $ids['6010'], 'debit' => '600'], ['account_id' => $ids['1010'], 'credit' => '600']]]);
        $this->journal(['date' => '2026-12-01', 'memo' => 'After', 'lines' => [['account_id' => $ids['1010'], 'debit' => '1'], ['account_id' => $ids['4010'], 'credit' => '1']]]);

        $this->getJson("/api/v1/accounting/ledger/{$ids['1010']}?date_from=2026-11-01&date_to=2026-11-30")->assertOk()
            ->assertJsonPath('data.account.code', '1010')
            ->assertJsonPath('data.opening_balance', '400.00')
            ->assertJsonCount(2, 'data.lines')
            ->assertJsonPath('data.lines.0.memo', 'Sale')
            ->assertJsonPath('data.lines.0.balance', '650.50')
            ->assertJsonPath('data.lines.1.credit', '600.00')
            ->assertJsonPath('data.lines.1.balance', '50.50')
            ->assertJsonPath('data.total_debit', '250.50')
            ->assertJsonPath('data.total_credit', '600.00')
            ->assertJsonPath('data.closing_balance', '50.50');

        // CSV / XLSX / PDF export (list account-ledger): opening row, lines with running balance, closing row.
        $csv = $this->csvRows($this->get("/api/v1/accounting/ledger/{$ids['1010']}?date_from=2026-11-01&date_to=2026-11-30&export=csv")->assertOk());
        $csv = array_values(array_filter($csv, fn (array $row) => in_array('Opening balance', $row, true) || in_array('Closing balance', $row, true) || in_array('Sale', $row, true) || in_array('Rent', $row, true)));
        $this->assertCount(4, $csv);
        $this->assertContains('Opening balance', $csv[0]);
        $this->assertContains('400.00', $csv[0]);
        $this->assertContains('JV-000002', $csv[1]);
        $this->assertContains('650.50', $csv[1]);
        $this->assertContains('50.50', $csv[2]);
        $this->assertContains('Closing balance', $csv[3]);
        $this->assertContains('50.50', $csv[3]);
        $this->get("/api/v1/accounting/ledger/{$ids['1010']}?export=xlsx")->assertOk();
        $this->get("/api/v1/accounting/ledger/{$ids['1010']}?export=doc")->assertStatus(422);

        // Credit-normal accounts run on the credit side.
        $this->getJson("/api/v1/accounting/ledger/{$ids['4010']}?date_from=2026-11-01&date_to=2026-12-31")
            ->assertJsonPath('data.opening_balance', '400.00')->assertJsonPath('data.closing_balance', '651.50');
        $this->getJson("/api/v1/accounting/ledger/{$ids['1010']}?date_from=2026-11-30&date_to=2026-11-01")->assertStatus(422);
        $this->getJson('/api/v1/accounting/journals?account_id='.$ids['6010'])->assertJsonCount(1, 'data')->assertJsonPath('data.0.memo', 'Rent');
        $this->getJson('/api/v1/accounting/journals?search=aft')->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/accounting/journals?date_from=2026-11-01&date_to=2026-11-30')->assertJsonCount(2, 'data')->assertJsonPath('data.0.memo', 'Rent');
    }

    public function test_trial_balance_balance_sheet_and_ledger_pnl_follow_the_fiscal_year(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $this->opening(['date' => '2026-01-01', 'lines' => [['account_id' => $ids['1040'], 'debit' => '10000']]]);
        // Fiscal year 2025-07-01 … 2026-06-30: profit 1,000.
        $this->journal(['date' => '2026-03-01', 'memo' => 'Old sale', 'lines' => [['account_id' => $ids['1010'], 'debit' => '1500'], ['account_id' => $ids['4010'], 'credit' => '1500']]]);
        $this->journal(['date' => '2026-03-02', 'memo' => 'Old cost', 'lines' => [['account_id' => $ids['5010'], 'debit' => '500'], ['account_id' => $ids['1200'], 'debit' => '200'], ['account_id' => $ids['2010'], 'credit' => '700']]]);
        // Fiscal year from 2026-07-01: profit 2,000 − 300 − 100 (returns) = 1,600.
        $this->journal(['date' => '2026-08-01', 'memo' => 'Sale', 'lines' => [['account_id' => $ids['1020'], 'debit' => '2300'], ['account_id' => $ids['4010'], 'credit' => '2000'], ['account_id' => $ids['2100'], 'credit' => '300']]]);
        $this->journal(['date' => '2026-08-02', 'memo' => 'Rent', 'lines' => [['account_id' => $ids['6010'], 'debit' => '300'], ['account_id' => $ids['1010'], 'credit' => '300']]]);
        $this->journal(['date' => '2026-08-03', 'memo' => 'Return', 'lines' => [['account_id' => $ids['4020'], 'debit' => '100'], ['account_id' => $ids['1010'], 'credit' => '100']]]);

        $trial = $this->getJson('/api/v1/reports/trial_balance?as_of=2026-08-31')->assertOk();
        $trial->assertJsonPath('meta.totals.debit', '14500.00')->assertJsonPath('meta.totals.credit', '14500.00')->assertJsonPath('meta.balanced', true);
        $this->assertSame(['1010', '1020', '1040', '1200', '2010', '2100', '3020', '4010', '4020', '5010', '6010'], array_column($trial->json('data'), 'code'));
        $this->getJson('/api/v1/reports/trial_balance?as_of=2026-02-01')->assertJsonPath('meta.totals.debit', '10000.00');
        // H2a: "as of" = every line minus the later ones; accounts with only later lines are not listed.
        $this->assertSame(['1040', '3020'], array_column($this->getJson('/api/v1/reports/trial_balance?as_of=2026-02-01')->json('data'), 'code'));
        $this->getJson('/api/v1/reports/balance_sheet?as_of=2026-05-31')->assertJsonPath('meta.balanced', true)
            ->assertJsonPath('meta.summary.current_year_profit', '1000.00')->assertJsonPath('meta.summary.total_assets', '11700.00');
        $flatten = function (array $nodes) use (&$flatten): array {
            return array_merge([], ...array_map(fn (array $n) => [$n, ...$flatten($n['children'])], $nodes));
        };
        $chart = collect($flatten($this->getJson('/api/v1/accounting/accounts?as_of=2026-02-01')->assertOk()->json('data')))->keyBy('code');
        $this->assertSame('10000.00', $chart['1040']['balance']);
        $this->assertSame('0.00', $chart['1010']['balance']);

        $sheet = $this->getJson('/api/v1/reports/balance_sheet?as_of=2026-08-31')->assertOk();
        $sheet->assertJsonPath('meta.balanced', true)->assertJsonPath('meta.fiscal_year_start', '2026-07-01')
            ->assertJsonPath('meta.summary.total_assets', '13600.00')
            ->assertJsonPath('meta.summary.total_liabilities', '1000.00')
            ->assertJsonPath('meta.summary.total_equity', '12600.00')
            ->assertJsonPath('meta.summary.current_year_profit', '1600.00');
        $lines = collect($sheet->json('data'))->keyBy('key');
        $this->assertSame('1000.00', $lines['earlier_profit']['amount']);
        $this->assertSame('13600.00', $lines['total_liabilities_and_equity']['amount']);

        // Fiscal year = calendar year: all 2,600 profit is this year's.
        $this->patchJson('/api/v1/accounting/settings', ['fiscal_year_start_month' => 1])->assertOk()
            ->assertJsonPath('data.fiscal_year_start_month', 1)->assertJsonPath('data.current_fiscal_year_start', CarbonImmutable::now('Asia/Dhaka')->startOfYear()->toDateString());
        $this->getJson('/api/v1/reports/balance_sheet?as_of=2026-08-31')
            ->assertJsonPath('meta.balanced', true)->assertJsonPath('meta.fiscal_year_start', '2026-01-01')->assertJsonPath('meta.summary.current_year_profit', '2600.00');
        $this->patchJson('/api/v1/accounting/settings', ['fiscal_year_start_month' => 13])->assertStatus(422);
        $this->assertDatabaseHas('audit_logs', ['action' => 'accounting.settings_updated', 'organization_id' => $org->id]);

        $pnl = $this->getJson('/api/v1/reports/ledger_pnl?date_from=2026-07-01&date_to=2026-08-31')->assertOk();
        $pnl->assertJsonPath('meta.summary.total_income', '1900.00')->assertJsonPath('meta.summary.total_expenses', '300.00')->assertJsonPath('meta.summary.net_profit', '1600.00');
        $this->assertSame('-100.00', collect($pnl->json('data'))->firstWhere('code', '4020')['amount']);

        $keys = array_column($this->getJson('/api/v1/reports')->json('data.reports') ?? $this->getJson('/api/v1/reports')->json('data'), 'key');
        $this->assertContains('trial_balance', $keys);
        $this->assertContains('balance_sheet', $keys);
        $this->assertContains('ledger_pnl', $keys);
    }

    public function test_permissions_follow_the_roles(): void
    {
        ['organization' => $org, 'branch' => $branch, 'admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $journalId = $this->journal(['date' => '2026-11-10', 'memo' => 'x', 'branch_id' => $branch->id, 'lines' => [['account_id' => $ids['1010'], 'debit' => '5'], ['account_id' => $ids['4010'], 'credit' => '5']]])->json('data.id');
        $body = ['date' => '2026-11-10', 'memo' => 'y', 'lines' => [['account_id' => $ids['1010'], 'debit' => '5'], ['account_id' => $ids['4010'], 'credit' => '5']]];

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]));
        $this->getJson('/api/v1/accounting/accounts')->assertForbidden();
        $this->getJson('/api/v1/reports/trial_balance')->assertForbidden();

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]));
        $this->getJson('/api/v1/accounting/accounts')->assertOk();
        $this->getJson("/api/v1/accounting/journals/{$journalId}")->assertOk();
        $this->getJson('/api/v1/accounting/settings')->assertOk();
        $this->getJson('/api/v1/reports/balance_sheet')->assertOk();
        $this->journal($body)->assertForbidden();
        $this->patchJson('/api/v1/accounting/settings', ['posting_enabled' => false])->assertForbidden();
        $this->postJson('/api/v1/accounting/repost', [])->assertForbidden();

        // Audit 8, AC-01: a one-branch accountant books for their branch; organization-wide
        // writes (no branch, settings, repost) need access to every branch.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]));
        $this->journal(['branch_id' => $branch->id] + $body)->assertCreated();
        $this->journal($body)->assertForbidden();
        $this->patchJson('/api/v1/accounting/settings', ['posting_enabled' => false])->assertForbidden();
        $this->postJson('/api/v1/accounting/repost', [])->assertForbidden();
        $this->getJson('/api/v1/accounting/posting-status')->assertOk()->assertJsonStructure(['data' => ['failures', 'unposted_counts', 'posted_from']]);

        $everywhere = $this->createUserWithRole($org, SystemRole::Accountant);
        $this->actingAsUser($admin)->patchJson("/api/v1/users/{$everywhere->id}", [
            'permission_overrides' => [['permission' => 'branches.access_all', 'effect' => 'grant']],
        ])->assertOk();
        $this->actingAsUser($everywhere);
        $this->journal($body)->assertCreated();
        $this->patchJson('/api/v1/accounting/settings', ['posting_enabled' => false])->assertOk()->assertJsonPath('data.posting_enabled', false);
        $this->postJson('/api/v1/accounting/repost', [])->assertStatus(202);
    }

    public function test_the_demo_seeder_opens_the_books_90_days_back(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->app->call([$this->app->make(DemoAccountingSeeder::class), 'run'], ['organizationId' => $org->id, 'adminId' => $admin->id]);

        $this->actingAsUser($admin);
        $from = CarbonImmutable::now('Asia/Dhaka')->subDays(90)->toDateString();
        $this->getJson('/api/v1/accounting/settings')->assertJsonPath('data.posted_from', $from);
        $this->getJson('/api/v1/accounting/opening-balances')->assertJsonPath('data.date', $from)->assertJsonPath('data.total', '170000.00');
        $this->getJson('/api/v1/reports/trial_balance')->assertJsonPath('meta.balanced', true)->assertJsonPath('meta.totals.debit', '170000.00');
    }

    public function test_books_are_isolated_by_organization_and_branch(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant();
        $other = $this->createBranch($org, 'B2');
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $mainJournal = $this->journal(['date' => '2026-11-10', 'memo' => 'Main', 'branch_id' => $main->id, 'lines' => [['account_id' => $ids['1010'], 'debit' => '100'], ['account_id' => $ids['4010'], 'credit' => '100']]])->json('data.id');
        $otherJournal = $this->journal(['date' => '2026-11-10', 'memo' => 'Other', 'branch_id' => $other->id, 'lines' => [['account_id' => $ids['1010'], 'debit' => '40'], ['account_id' => $ids['4010'], 'credit' => '40']]])->json('data.id');
        $this->journal(['date' => '2026-11-10', 'memo' => 'Head office', 'lines' => [['account_id' => $ids['1010'], 'debit' => '7'], ['account_id' => $ids['4010'], 'credit' => '7']]]);

        $this->assertSame('147.00', collect($this->getJson('/api/v1/accounting/accounts')->json('data'))->firstWhere('code', '1010')['balance']);
        $this->assertSame('40.00', collect($this->getJson("/api/v1/accounting/accounts?branch_id={$other->id}")->json('data'))->firstWhere('code', '1010')['balance']);

        // A manager of the main branch sees only its lines and journals.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$main->id]));
        $this->assertSame('100.00', collect($this->getJson('/api/v1/accounting/accounts')->json('data'))->firstWhere('code', '1010')['balance']);
        $this->getJson('/api/v1/accounting/journals')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $mainJournal);
        $this->getJson("/api/v1/accounting/journals/{$otherJournal}")->assertNotFound();
        $this->getJson("/api/v1/accounting/accounts?branch_id={$other->id}")->assertForbidden();
        $this->getJson("/api/v1/accounting/ledger/{$ids['1010']}?date_from=2026-11-01&date_to=2026-11-30")->assertJsonPath('data.closing_balance', '100.00');
        $this->getJson('/api/v1/reports/trial_balance?as_of=2026-11-30')->assertJsonPath('meta.totals.debit', '100.00');

        // Another organization sees none of it and cannot use its accounts.
        ['admin' => $otherAdmin, 'organization' => $otherOrg] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($otherAdmin);
        $this->getJson("/api/v1/accounting/journals/{$mainJournal}")->assertNotFound();
        $this->getJson("/api/v1/accounting/ledger/{$ids['1010']}")->assertNotFound();
        $this->patchJson("/api/v1/accounting/accounts/{$ids['1010']}", ['name' => 'Mine'])->assertNotFound();
        $this->getJson('/api/v1/accounting/journals')->assertJsonCount(0, 'data');
        $theirs = collect($this->getJson('/api/v1/accounting/accounts')->json('data'))->keyBy('code');
        $this->assertSame('0.00', $theirs['1010']['balance']);
        $this->assertNotSame($ids['1010'], $theirs['1010']['id']);
        $this->journal(['date' => '2026-11-10', 'memo' => 'Foreign', 'lines' => [['account_id' => $ids['1010'], 'debit' => '1'], ['account_id' => $theirs['4010']['id'], 'credit' => '1']]])
            ->assertStatus(422)->assertJsonValidationErrors('lines.0.account_id', 'error.details');
        $this->journal(['date' => '2026-11-10', 'memo' => 'Foreign branch', 'branch_id' => $main->id, 'lines' => [['account_id' => $theirs['1010']['id'], 'debit' => '1'], ['account_id' => $theirs['4010']['id'], 'credit' => '1']]])
            ->assertStatus(422)->assertJsonValidationErrors('branch_id', 'error.details');
        $this->getJson('/api/v1/reports/trial_balance')->assertJsonPath('meta.totals.debit', '0.00');
        $this->assertSame(0, Journal::query()->withoutGlobalScopes()->where('organization_id', $otherOrg->id)->count());
    }

    /**
     * @return array<string, string> code => account id
     */
    private function accountIds(): array
    {
        $this->getJson('/api/v1/accounting/accounts')->assertOk();

        return Account::query()->pluck('id', 'code')->all();
    }

    private function journal(array $body): TestResponse
    {
        return $this->postJson('/api/v1/accounting/journals', $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    private function opening(array $body): TestResponse
    {
        return $this->postJson('/api/v1/accounting/opening-balances', $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }
}
