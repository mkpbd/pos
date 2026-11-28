<?php

namespace App\Modules\Accounting\Tests\Concerns;

use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * ACC1 §3 tests: the automatic journals of source documents, as readable lines.
 */
trait ReadsJournals
{
    /** Posting from an early day, so documents dated today in any timezone are posted. */
    protected function postFrom(Organization $organization, string $date = '2020-01-01'): void
    {
        $this->inTenant($organization, fn () => app(AccountingSettings::class)->update($organization->id, ['posted_from' => $date]));
    }

    protected function today(): string
    {
        return CarbonImmutable::now('Asia/Dhaka')->toDateString();
    }

    protected function journal(string $sourceType, string $sourceId, string $kind = 'post'): ?object
    {
        return DB::table('journals')->where('source_type', $sourceType)->where('source_id', $sourceId)->where('kind', $kind)->first();
    }

    protected function journalCount(string $sourceType, string $sourceId): int
    {
        return DB::table('journals')->where('source_type', $sourceType)->where('source_id', $sourceId)->count();
    }

    /**
     * The journal's lines as "dr cash 150.00" (with " customer:<id>" / " supplier:<id>" for a party),
     * in posting order; asserts the journal balances and every line is on $branchId when given.
     *
     * @return list<string>
     */
    protected function journalLines(string $sourceType, string $sourceId, string $kind = 'post', ?string $branchId = null): array
    {
        $journal = $this->journal($sourceType, $sourceId, $kind);
        $this->assertNotNull($journal, "No {$kind} journal for {$sourceType} {$sourceId}.");

        $rows = DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->where('l.journal_id', $journal->id)->orderBy('l.position')
            ->get(['a.system_key', 'a.code', 'l.debit', 'l.credit', 'l.party_type', 'l.party_id', 'l.branch_id']);
        $debit = $credit = '0.00';
        $lines = [];
        foreach ($rows as $row) {
            $debit = bcadd($debit, (string) $row->debit, 2);
            $credit = bcadd($credit, (string) $row->credit, 2);
            if ($branchId !== null) {
                $this->assertSame($branchId, $row->branch_id, 'every line is on the document\'s branch');
            }
            $isDebit = bccomp((string) $row->debit, '0', 2) > 0;
            $lines[] = trim(($isDebit ? 'dr ' : 'cr ').($row->system_key ?? $row->code).' '.($isDebit ? $row->debit : $row->credit)
                .($row->party_type !== null ? " {$row->party_type}:{$row->party_id}" : ''));
        }
        $this->assertSame($debit, $credit, 'debits equal credits');

        return $lines;
    }

    /**
     * The organization's books: Σ debit, Σ credit, the balance sheet (assets vs liabilities +
     * equity + current profit) and the debit-minus-credit balance of each account by system key.
     *
     * @return array{debit: string, credit: string, assets: string, liabilities_and_equity: string, balances: array<string, string>}
     */
    protected function books(Organization $organization): array
    {
        $rows = DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->where('l.organization_id', $organization->id)
            ->groupBy('a.type', 'a.system_key', 'a.code')
            ->selectRaw('a.type, a.system_key, a.code, SUM(l.debit)::text as debit, SUM(l.credit)::text as credit')->get();

        $total = ['debit' => '0.00', 'credit' => '0.00'];
        $byType = ['asset' => '0.00', 'liability' => '0.00', 'equity' => '0.00', 'income' => '0.00', 'expense' => '0.00'];
        $balances = [];
        foreach ($rows as $row) {
            $total['debit'] = bcadd($total['debit'], $row->debit, 2);
            $total['credit'] = bcadd($total['credit'], $row->credit, 2);
            $net = bcsub($row->debit, $row->credit, 2);
            $byType[$row->type] = bcadd($byType[$row->type], $net, 2);
            $balances[$row->system_key ?? $row->code] = $net;
        }
        // Credit-normal sides: liabilities, equity and the current profit (income − expenses).
        $claims = bcsub('0', bcadd(bcadd($byType['liability'], $byType['equity'], 2), bcadd($byType['income'], $byType['expense'], 2), 2), 2);

        return $total + ['assets' => $byType['asset'], 'liabilities_and_equity' => $claims, 'balances' => $balances];
    }
}
