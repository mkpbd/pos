<?php

namespace App\Modules\Accounting\Application\Statements;

use App\Modules\Accounting\Application\Queries\AccountBalances;
use App\Modules\Accounting\Domain\AccountType;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;

/**
 * ACC3c: the books line by line — the general ledger (every account with a balance or lines,
 * each with its opening balance, lines with a running balance and closing balance) and the day
 * book (every journal of the period with its lines). A listing over the line limit is refused
 * (STATEMENT_TOO_LARGE): the screen asks for fewer days, the export allows more lines.
 */
class BookListings
{
    public const GENERAL_LEDGER = 'general_ledger';

    public const DAY_BOOK = 'day_book';

    /** Lines shown on screen. */
    public const SCREEN_LIMIT = 5000;

    /** Lines in an export file. */
    public const EXPORT_LIMIT = 50000;

    public function __construct(private readonly AccountBalances $balances) {}

    /**
     * @param  list<string>|null  $branchIds
     * @param  string|null  $accountId  only this account and its sub-accounts
     * @return array{accounts: list<array<string, mixed>>, total_debit: string, total_credit: string}
     */
    public function generalLedger(string $organizationId, ?array $branchIds, string $from, string $to, ?string $accountId, int $limit): array
    {
        $chart = StatementChart::load($organizationId);
        $only = $accountId !== null ? StatementChart::withDescendants($chart, $accountId) : null;
        $lines = $this->balances->lines($organizationId, $branchIds, $from, $to)
            ->when($only !== null, fn ($q) => $q->whereIn('l.account_id', $only));
        $this->assertWithin((clone $lines)->count(), $limit);

        $rows = $lines->orderBy('j.date')->orderBy('j.number')->orderBy('l.position')
            ->get(['l.id', 'l.account_id', 'l.debit', 'l.credit', 'l.description', 'j.id as journal_id', 'j.number', 'j.date', 'j.memo', 'j.source_type', 'j.source_id', 'j.source_number'])
            ->groupBy('account_id');
        $before = CarbonImmutable::createFromFormat('!Y-m-d', $from)->subDay()->toDateString();
        $opening = $this->balances->totals($organizationId, $branchIds, null, $before);

        $accounts = [];
        $totalDebit = $totalCredit = '0.00';
        foreach ($chart as $id => $a) {
            if ($only !== null && ! in_array($id, $only, true)) {
                continue;
            }
            $o = $opening[$id] ?? null;
            $balance = $o === null ? '0.00' : AccountBalances::balance($a->type, $o['debit'], $o['credit']);
            $accountLines = $rows->get($id) ?? collect();
            if ($accountLines->isEmpty() && Decimal::isZero($balance)) {
                continue;
            }
            $debitNormal = AccountType::isDebitNormal($a->type);
            $entry = ['account' => ['id' => $id, 'code' => $a->code, 'name' => $a->name, 'type' => $a->type, 'system_key' => $a->system_key], 'opening_balance' => $balance, 'lines' => []];
            $debit = $credit = '0.00';
            foreach ($accountLines as $r) {
                $d = Decimal::round((string) $r->debit, 2);
                $c = Decimal::round((string) $r->credit, 2);
                $balance = Decimal::add($balance, $debitNormal ? Decimal::sub($d, $c, 2) : Decimal::sub($c, $d, 2), 2);
                $debit = Decimal::add($debit, $d, 2);
                $credit = Decimal::add($credit, $c, 2);
                $entry['lines'][] = [
                    'id' => (string) $r->id,
                    'date' => substr((string) $r->date, 0, 10),
                    'journal' => ['id' => (string) $r->journal_id, 'number' => $r->number],
                    'memo' => $r->memo,
                    'description' => $r->description,
                    'source' => $r->source_type === null ? null : ['type' => $r->source_type, 'id' => $r->source_id, 'number' => $r->source_number],
                    'debit' => $d,
                    'credit' => $c,
                    'balance' => $balance,
                ];
            }
            $accounts[] = $entry + ['total_debit' => $debit, 'total_credit' => $credit, 'closing_balance' => $balance];
            $totalDebit = Decimal::add($totalDebit, $debit, 2);
            $totalCredit = Decimal::add($totalCredit, $credit, 2);
        }

        return ['accounts' => $accounts, 'total_debit' => $totalDebit, 'total_credit' => $totalCredit];
    }

    /**
     * @param  list<string>|null  $branchIds
     * @return array{journals: list<array<string, mixed>>, total_debit: string, total_credit: string}
     */
    public function dayBook(string $organizationId, ?array $branchIds, string $from, string $to, int $limit): array
    {
        $lines = $this->balances->lines($organizationId, $branchIds, $from, $to)
            ->join('accounts as a', 'a.id', '=', 'l.account_id');
        $this->assertWithin((clone $lines)->count(), $limit);

        $rows = $lines->orderBy('j.date')->orderBy('j.number')->orderBy('l.position')
            ->get(['l.id', 'l.debit', 'l.credit', 'l.description', 'a.id as account_id', 'a.code', 'a.name', 'a.system_key',
                'j.id as journal_id', 'j.number', 'j.date', 'j.memo', 'j.kind', 'j.branch_id', 'j.source_type', 'j.source_id', 'j.source_number']);

        $journals = [];
        $totalDebit = $totalCredit = '0.00';
        foreach ($rows as $r) {
            $id = (string) $r->journal_id;
            $journals[$id] ??= [
                'id' => $id,
                'number' => $r->number,
                'date' => substr((string) $r->date, 0, 10),
                'memo' => $r->memo,
                'kind' => $r->kind,
                'branch_id' => $r->branch_id,
                'source' => $r->source_type === null ? null : ['type' => $r->source_type, 'id' => $r->source_id, 'number' => $r->source_number],
                'lines' => [],
                'total' => '0.00',
            ];
            $d = Decimal::round((string) $r->debit, 2);
            $c = Decimal::round((string) $r->credit, 2);
            $journals[$id]['lines'][] = [
                'id' => (string) $r->id,
                'account' => ['id' => (string) $r->account_id, 'code' => $r->code, 'name' => $r->name, 'system_key' => $r->system_key],
                'description' => $r->description,
                'debit' => $d,
                'credit' => $c,
            ];
            $journals[$id]['total'] = Decimal::add($journals[$id]['total'], $d, 2);
            $totalDebit = Decimal::add($totalDebit, $d, 2);
            $totalCredit = Decimal::add($totalCredit, $c, 2);
        }

        return ['journals' => array_values($journals), 'total_debit' => $totalDebit, 'total_credit' => $totalCredit];
    }

    private function assertWithin(int $count, int $limit): void
    {
        if ($count > $limit) {
            throw new BusinessRuleViolation('STATEMENT_TOO_LARGE', "This period has {$count} journal lines; at most {$limit} can be listed. Choose fewer days.", ['lines' => $count, 'limit' => $limit]);
        }
    }
}
