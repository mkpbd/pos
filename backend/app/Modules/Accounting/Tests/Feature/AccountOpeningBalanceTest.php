<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Application\Queries\AccountBalances;
use App\Modules\Accounting\Application\Queries\ChartQueries;
use App\Modules\Accounting\Application\Queries\ReconciliationQueries;
use App\Modules\Accounting\Infrastructure\Models\Account;
use App\Modules\Accounting\Infrastructure\Models\BankReconciliation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * H2b: the opening balances computed from the account's whole balance (index-only) are those of
 * the direct sums they replaced — the ledger's (all lines − the listed range − the lines after
 * it, against every earlier line) for debit- and credit-normal accounts, branch scopes and
 * ranges before, across and after the journals; and a draft bank reconciliation's (the
 * account's lines on finished reconciliations, against the lines through the reconciliation
 * lines).
 */
class AccountOpeningBalanceTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    /** @return array<string, string> */
    private function accountIds(): array
    {
        $this->getJson('/api/v1/accounting/accounts')->assertOk();

        return Account::query()->pluck('id', 'code')->all();
    }

    /** The ledger's opening balance as summed before H2b: every line dated before $from. */
    private function directOpening(Account $account, ?array $branchIds, string $from): string
    {
        $row = DB::table('journal_lines as l')->join('journals as j', 'j.id', '=', 'l.journal_id')
            ->where('l.organization_id', $account->organization_id)->where('l.account_id', $account->id)
            ->when($branchIds !== null, fn ($q) => $q->whereIn('l.branch_id', $branchIds))->where('j.date', '<', $from)
            ->selectRaw('COALESCE(SUM(l.debit), 0) as debit, COALESCE(SUM(l.credit), 0) as credit')->first();

        return Decimal::round(AccountBalances::balance($account->type, (string) $row->debit, (string) $row->credit), 2);
    }

    public function test_ledger_opening_balance_equals_the_direct_sum_of_earlier_lines(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant();
        $other = $this->createBranch($org, 'B2');
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        mt_srand(20261202);
        $journals = [];
        for ($i = 0; $i < 40; $i++) {
            $amount = mt_rand(1, 99999).'.'.sprintf('%02d', mt_rand(0, 99));
            $cashSide = mt_rand(0, 1) === 0 ? 'debit' : 'credit';
            $journals[] = $this->postJson('/api/v1/accounting/journals', array_filter([
                'date' => sprintf('2026-%02d-%02d', mt_rand(9, 12), mt_rand(1, 28)), 'memo' => "J{$i}",
                'branch_id' => [$main->id, $other->id, null][mt_rand(0, 2)],
                'lines' => [['account_id' => $ids['1010'], $cashSide => $amount], ['account_id' => $ids['4010'], $cashSide === 'debit' ? 'credit' : 'debit' => $amount]],
            ]), ['Idempotency-Key' => (string) Str::uuid()])->assertCreated()->json('data');
        }
        // A reversal: the same amounts on the opposite sides.
        $this->postJson("/api/v1/accounting/journals/{$journals[3]['id']}/reverse", ['date' => '2026-11-15'], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();

        $chart = app(ChartQueries::class);
        $checked = 0;
        foreach (['1010', '4010'] as $code) {
            $account = Account::query()->findOrFail($ids[$code]);
            foreach ([null, [$main->id], [$other->id], [$main->id, $other->id]] as $branchIds) {
                foreach ([['2026-01-01', '2026-01-31'], ['2026-09-01', '2026-09-30'], ['2026-10-15', '2026-11-15'], ['2026-11-15', '2026-11-15'],
                    ['2026-12-10', '2027-01-31'], ['2027-02-01', '2027-02-28'], ['2026-09-01', '2026-12-31']] as [$from, $to]) {
                    $ledger = $chart->ledger($account, $branchIds, $from, $to);
                    $this->assertSame($this->directOpening($account, $branchIds, $from), $ledger['opening_balance'], "{$code} ".json_encode($branchIds)." {$from}..{$to}");
                    // The closing balance is the opening of the next day either way.
                    $next = date('Y-m-d', strtotime($to.' +1 day'));
                    $this->assertSame($this->directOpening($account, $branchIds, $next), $ledger['closing_balance']);
                    $checked += $ledger['opening_balance'] !== '0.00' && $ledger['lines'] !== [] ? 1 : 0;
                }
            }
        }
        $this->assertGreaterThan(10, $checked, 'non-trivial openings with lines in range');
    }

    public function test_reconciliation_opening_balance_equals_the_sum_through_reconciliation_lines(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $bank = $ids['1040'];
        foreach ([['2026-11-01', '1000.25', true], ['2026-11-03', '200.10', false], ['2026-11-08', '75.00', true], ['2026-11-12', '500.00', true],
            ['2026-11-15', '33.33', false], ['2026-11-20', '640.00', true], ['2026-11-25', '12.50', false]] as $n => [$date, $amount, $in]) {
            $this->postJson('/api/v1/accounting/transfers', ['date' => $date, 'amount' => $amount, 'memo' => "T{$n}",
                'from_account_id' => $in ? $ids['1010'] : $bank, 'to_account_id' => $in ? $bank : $ids['1010']], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
        }
        $lines = DB::table('journal_lines as l')->join('journals as j', 'j.id', '=', 'l.journal_id')->where('l.account_id', $bank)
            ->orderBy('j.date')->get(['l.id', 'l.debit', 'l.credit'])->all();
        $net = fn (array $ticked) => array_reduce($ticked, fn (string $c, object $l) => Decimal::add($c, Decimal::sub((string) $l->debit, (string) $l->credit, 2), 2), '0.00');

        $queries = app(ReconciliationQueries::class);
        $direct = function (BankReconciliation $r): string {
            $row = DB::table('bank_reconciliation_lines as rl')->join('bank_reconciliations as r', 'r.id', '=', 'rl.bank_reconciliation_id')
                ->join('journal_lines as l', 'l.id', '=', 'rl.journal_line_id')
                ->where('r.organization_id', $r->organization_id)->where('r.account_id', $r->account_id)->where('r.status', BankReconciliation::FINISHED)
                ->selectRaw('COALESCE(SUM(l.debit), 0) as debit, COALESCE(SUM(l.credit), 0) as credit')->first();

            return Decimal::sub((string) $row->debit, (string) $row->credit, 2);
        };
        $opening = '0.00';
        foreach ([['2026-11-05', [0, 1]], ['2026-11-16', [2, 4]], ['2026-11-30', [3, 5]]] as [$date, $tick]) {
            $ticked = array_map(fn (int $i) => $lines[$i], $tick);
            $statement = Decimal::add($opening, $net($ticked), 2);
            $id = $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $bank, 'statement_date' => $date, 'statement_balance' => $statement])->assertCreated()->json('data.id');
            $this->putJson("/api/v1/accounting/reconciliations/{$id}/lines", ['journal_line_ids' => array_column($ticked, 'id')])->assertOk();
            $draft = BankReconciliation::query()->findOrFail($id);
            $this->assertSame($direct($draft), $queries->openingBalance($draft));
            $this->assertSame($opening, $queries->openingBalance($draft));
            $this->postJson("/api/v1/accounting/reconciliations/{$id}/finish")->assertOk();
            $opening = $statement;
        }
        // A new draft after three finished ones: every reconciled line counts, the open one does not.
        $id = $this->postJson('/api/v1/accounting/reconciliations', ['account_id' => $bank, 'statement_date' => '2026-12-05', 'statement_balance' => '1'])->assertCreated()->json('data.id');
        $draft = BankReconciliation::query()->findOrFail($id);
        $this->assertSame($direct($draft), $queries->openingBalance($draft));
        $this->assertSame($opening, $queries->openingBalance($draft));
        $this->assertNotSame('0.00', $opening);
    }
}
