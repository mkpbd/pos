<?php

namespace App\Modules\Accounting\Application\Queries;

use App\Modules\Accounting\Domain\AccountType;
use App\Modules\Accounting\Domain\StatementGroup;
use App\Modules\Accounting\Infrastructure\Models\Account;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;

/**
 * ACC1: the chart of accounts as a tree, each account with its balance as of a day (on its
 * normal side) and the total including its sub-accounts; and one account's ledger.
 */
class ChartQueries
{
    public function __construct(private readonly AccountBalances $balances) {}

    /**
     * @param  list<string>|null  $branchIds
     * @return list<array<string, mixed>> root accounts by code, each with `children`
     */
    public function tree(string $organizationId, ?array $branchIds, string $asOf): array
    {
        $accounts = Account::query()->where('organization_id', $organizationId)->orderBy('code')->get();
        $totals = $this->balances->totals($organizationId, $branchIds, null, $asOf);

        $nodes = [];
        foreach ($accounts as $a) {
            $t = $totals[$a->id] ?? ['debit' => '0.00', 'credit' => '0.00'];
            $nodes[$a->id] = [
                'id' => $a->id,
                'code' => $a->code,
                'name' => $a->name,
                'type' => $a->type,
                'parent_id' => $a->parent_id,
                'system_key' => $a->system_key,
                'is_system' => $a->system_key !== null,
                'is_active' => $a->is_active,
                'is_money' => $a->is_money,
                'bank_name' => $a->bank_name,
                'account_number' => Account::maskNumber($a->account_number),
                'bank_branch' => $a->bank_branch,
                'statement_group' => $a->statement_group,
                'effective_statement_group' => StatementGroup::effective($a->type, $a->system_key, $a->statement_group),
                'debit' => $t['debit'],
                'credit' => $t['credit'],
                'balance' => AccountBalances::balance($a->type, $t['debit'], $t['credit']),
                'total_balance' => '0.00',
                'children' => [],
            ];
        }

        // Attach children bottom-up (accounts sorted by code; depth is small).
        $roots = [];
        $attach = function (string $id) use (&$attach, &$nodes): array {
            $node = $nodes[$id];
            $total = $node['balance'];
            foreach ($nodes as $childId => $child) {
                if ($child['parent_id'] === $id) {
                    $built = $attach($childId);
                    $node['children'][] = $built;
                    $total = Decimal::add($total, $built['total_balance'], 2);
                }
            }
            $node['total_balance'] = $total;

            return $node;
        };
        foreach ($nodes as $id => $node) {
            if ($node['parent_id'] === null || ! isset($nodes[$node['parent_id']])) {
                $roots[] = $attach($id);
            }
        }

        return $roots;
    }

    /**
     * Opening balance before $from, the lines from $from to $to with a running balance (on the
     * account's normal side) and the closing balance.
     *
     * @param  list<string>|null  $branchIds
     * @return array<string, mixed>
     */
    public function ledger(Account $account, ?array $branchIds, string $from, string $to): array
    {
        $rows = $this->balances->lines($account->organization_id, $branchIds, $from, $to)->where('l.account_id', $account->id)
            ->orderBy('j.date')->orderBy('j.number')->orderBy('l.position')
            ->get(['j.id as journal_id', 'j.number', 'j.date', 'j.memo', 'j.kind', 'j.source_type', 'j.source_id', 'j.source_number',
                'l.id', 'l.debit', 'l.credit', 'l.description', 'l.branch_id', 'l.party_type', 'l.party_id',
                // ACC2: on a finished bank reconciliation.
                DB::raw("EXISTS (SELECT 1 FROM bank_reconciliation_lines rl JOIN bank_reconciliations br ON br.id = rl.bank_reconciliation_id
                    WHERE rl.journal_line_id = l.id AND br.status = 'finished') AS reconciled")]);

        // H2b: the lines before $from, summed from the smaller side of the books (by the days of
        // journals before $from and after $to): directly, or as all the account's lines (one
        // index-only sum) − the listed lines − the lines after $to. The direct sum over every
        // earlier line took ~330 ms for a busy cash account and a recent range. Exact decimals,
        // so the same opening balance either way.
        $sum = 'COALESCE(SUM(l.debit), 0) as debit, COALESCE(SUM(l.credit), 0) as credit';
        $lines = fn () => $this->balances->lines($account->organization_id, $branchIds, null, null)->where('l.account_id', $account->id);
        $span = DB::table('journals')->where('organization_id', $account->organization_id)->selectRaw('MIN(date) as first, MAX(date) as last')->first();
        if ($span->first === null || strtotime($from) - strtotime((string) $span->first) <= strtotime((string) $span->last) - strtotime($to)) {
            $before = DB::query()->fromSub($lines()->where('j.date', '<', $from)->selectRaw($sum), 'b')->first();
            [$debit, $credit] = [(string) $before->debit, (string) $before->credit];
        } else {
            $all = DB::table('journal_lines as l')->where('l.organization_id', $account->organization_id)->where('l.account_id', $account->id)
                ->when($branchIds !== null, fn ($q) => $q->whereIn('l.branch_id', $branchIds))->selectRaw($sum)->first();
            $after = DB::query()->fromSub($lines()->where('j.date', '>', $to)->selectRaw($sum), 'a')->first();
            $debit = Decimal::sub((string) $all->debit, (string) $after->debit, 2);
            $credit = Decimal::sub((string) $all->credit, (string) $after->credit, 2);
            foreach ($rows as $r) {
                $debit = Decimal::sub($debit, (string) $r->debit, 2);
                $credit = Decimal::sub($credit, (string) $r->credit, 2);
            }
        }
        $balance = AccountBalances::balance($account->type, $debit, $credit);
        $openingBalance = Decimal::round($balance, 2);

        $debitNormal = AccountType::isDebitNormal($account->type);
        $totalDebit = $totalCredit = '0.00';
        $lines = [];
        foreach ($rows as $r) {
            $debit = Decimal::round((string) $r->debit, 2);
            $credit = Decimal::round((string) $r->credit, 2);
            $balance = Decimal::add($balance, $debitNormal ? Decimal::sub($debit, $credit, 2) : Decimal::sub($credit, $debit, 2), 2);
            $totalDebit = Decimal::add($totalDebit, $debit, 2);
            $totalCredit = Decimal::add($totalCredit, $credit, 2);
            $lines[] = [
                'id' => $r->id,
                'journal' => ['id' => $r->journal_id, 'number' => $r->number, 'kind' => $r->kind],
                'date' => substr((string) $r->date, 0, 10),
                'memo' => $r->memo,
                'description' => $r->description,
                'source' => $r->source_type === null ? null : ['type' => $r->source_type, 'id' => $r->source_id, 'number' => $r->source_number],
                'branch_id' => $r->branch_id,
                'party' => $r->party_type === null ? null : ['type' => $r->party_type, 'id' => $r->party_id],
                'debit' => $debit,
                'credit' => $credit,
                'balance' => $balance,
                'reconciled' => (bool) $r->reconciled,
            ];
        }

        return [
            'account' => ['id' => $account->id, 'code' => $account->code, 'name' => $account->name, 'type' => $account->type, 'system_key' => $account->system_key],
            'date_from' => $from,
            'date_to' => $to,
            'opening_balance' => $openingBalance,
            'lines' => $lines,
            'total_debit' => $totalDebit,
            'total_credit' => $totalCredit,
            'closing_balance' => $balance,
        ];
    }
}
