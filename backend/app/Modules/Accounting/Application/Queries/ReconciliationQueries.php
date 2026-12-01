<?php

namespace App\Modules\Accounting\Application\Queries;

use App\Modules\Accounting\Infrastructure\Models\BankReconciliation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC2: bank reconciliations — the list, and one reconciliation with its opening balance (the
 * lines reconciled before it), its candidate lines (unreconciled lines of the account up to the
 * statement date, or a finished one's own lines), the cleared balance and the difference.
 * Amounts are on the account's normal side (money accounts are assets: debit − credit).
 */
class ReconciliationQueries
{
    /** @var array<string, object> */
    private array $accounts = [];

    /** @var array<string, ?string> */
    private array $users = [];

    /**
     * @return LengthAwarePaginator<int, BankReconciliation>
     */
    public function paginate(string $organizationId, ?string $accountId, int $perPage): LengthAwarePaginator
    {
        return BankReconciliation::query()->where('organization_id', $organizationId)
            ->when($accountId !== null, fn ($q) => $q->where('account_id', $accountId))
            ->orderByDesc('statement_date')->orderByDesc('created_at')
            ->paginate($perPage);
    }

    /**
     * @return array<string, mixed>
     */
    public function summary(BankReconciliation $r): array
    {
        // A list page shows the same account and finisher on most rows: each is read once.
        $account = $this->accounts[$r->account_id] ??= DB::table('accounts')->where('id', $r->account_id)->first(['id', 'code', 'name']);
        $finishedBy = $r->finished_by === null ? null
            : ($this->users[$r->finished_by] ??= DB::table('users')->where('id', $r->finished_by)->value('name'));

        return [
            'id' => $r->id,
            'account' => ['id' => $account->id, 'code' => $account->code, 'name' => $account->name],
            'statement_date' => $r->statement_date->toDateString(),
            'statement_balance' => Decimal::round((string) $r->statement_balance, 2),
            'status' => $r->status,
            'finished_at' => $r->finished_at?->toIso8601String(),
            'finished_by' => $finishedBy,
            'created_at' => $r->created_at->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function detail(BankReconciliation $r): array
    {
        $opening = $this->openingBalance($r);
        $rows = $this->candidateLines($r)
            ->orderBy('j.date')->orderBy('j.number')->orderBy('l.position')
            ->get(['l.id', 'j.id as journal_id', 'j.number', 'j.date', 'j.memo', 'j.source_type', 'j.source_id', 'j.source_number',
                'l.description', 'l.debit', 'l.credit', 'rl.bank_reconciliation_id']);

        $cleared = $opening;
        $candidates = [];
        foreach ($rows as $row) {
            $debit = Decimal::round((string) $row->debit, 2);
            $credit = Decimal::round((string) $row->credit, 2);
            $ticked = $row->bank_reconciliation_id !== null;
            if ($ticked) {
                $cleared = Decimal::add($cleared, Decimal::sub($debit, $credit, 2), 2);
            }
            $candidates[] = [
                'id' => $row->id,
                'date' => substr((string) $row->date, 0, 10),
                'journal_id' => $row->journal_id,
                'journal_number' => $row->number,
                'memo' => $row->description ?? $row->memo,
                'source' => $row->source_type === null ? null : ['type' => $row->source_type, 'id' => $row->source_id, 'number' => $row->source_number],
                'debit' => $debit,
                'credit' => $credit,
                'ticked' => $ticked,
            ];
        }

        $statement = Decimal::round((string) $r->statement_balance, 2);

        return [
            ...$this->summary($r),
            'opening_balance' => $opening,
            'cleared_balance' => $cleared,
            'difference' => Decimal::sub($statement, $cleared, 2),
            'can_undo' => $r->status === BankReconciliation::FINISHED && $this->isLatestFinished($r),
            'candidates' => $candidates,
        ];
    }

    /** Statement balance − cleared balance (the finish gate). */
    public function difference(BankReconciliation $r): string
    {
        $ticked = DB::table('bank_reconciliation_lines as rl')->join('journal_lines as l', 'l.id', '=', 'rl.journal_line_id')
            ->where('rl.bank_reconciliation_id', $r->id)
            ->selectRaw('COALESCE(SUM(l.debit), 0) as debit, COALESCE(SUM(l.credit), 0) as credit')->first();
        $cleared = Decimal::add($this->openingBalance($r), Decimal::sub((string) $ticked->debit, (string) $ticked->credit, 2), 2);

        return Decimal::sub(Decimal::round((string) $r->statement_balance, 2), $cleared, 2);
    }

    /**
     * The account's lines reconciled before this one. A draft: every finished reconciliation of the
     * account. A finished one: its statement balance less its own lines (it finished with no
     * difference, and the ones before it cannot change while it stands).
     */
    public function openingBalance(BankReconciliation $r): string
    {
        $own = $r->status === BankReconciliation::FINISHED;
        $row = $own
            ? DB::table('bank_reconciliation_lines as rl')
                ->join('bank_reconciliations as r', 'r.id', '=', 'rl.bank_reconciliation_id')
                ->join('journal_lines as l', 'l.id', '=', 'rl.journal_line_id')
                ->where('r.id', $r->id)
                ->selectRaw('COALESCE(SUM(l.debit), 0) as debit, COALESCE(SUM(l.credit), 0) as credit')->first()
            // H2b: the account's lines (index-only) that a finished reconciliation of the account
            // holds — the same lines as through the reconciliation lines (a tick only takes lines
            // of the reconciliation's account, each line at most once), without fetching every
            // reconciled line from the heap (~190 ms for 23 000 lines).
            : DB::table('journal_lines as l')
                ->where('l.organization_id', $r->organization_id)->where('l.account_id', $r->account_id)
                ->whereExists(fn (Builder $q) => $q->from('bank_reconciliation_lines as rl')
                    ->join('bank_reconciliations as r', 'r.id', '=', 'rl.bank_reconciliation_id')
                    ->whereColumn('rl.journal_line_id', 'l.id')
                    ->where('r.organization_id', $r->organization_id)->where('r.account_id', $r->account_id)->where('r.status', BankReconciliation::FINISHED))
                ->selectRaw('COALESCE(SUM(l.debit), 0) as debit, COALESCE(SUM(l.credit), 0) as credit')->first();
        $sum = Decimal::sub((string) $row->debit, (string) $row->credit, 2);

        return $own ? Decimal::sub(Decimal::round((string) $r->statement_balance, 2), $sum, 2) : $sum;
    }

    /** No finished reconciliation of the account was finished after this one (finished_at is clock_timestamp(), to the microsecond). */
    public function isLatestFinished(BankReconciliation $r): bool
    {
        return ! DB::table('bank_reconciliations as o')->where('o.account_id', $r->account_id)
            ->where('o.status', BankReconciliation::FINISHED)->where('o.id', '<>', $r->id)
            ->whereRaw('o.finished_at > (SELECT finished_at FROM bank_reconciliations WHERE id = ?)', [$r->id])->exists();
    }

    /**
     * A draft: the account's lines dated up to the statement date that no other reconciliation
     * holds (its own ticked ones included). A finished one: its own lines.
     */
    private function candidateLines(BankReconciliation $r): Builder
    {
        $query = DB::table('journal_lines as l')
            ->join('journals as j', 'j.id', '=', 'l.journal_id')
            ->leftJoin('bank_reconciliation_lines as rl', 'rl.journal_line_id', '=', 'l.id')
            ->where('l.organization_id', $r->organization_id)->where('l.account_id', $r->account_id);

        if ($r->status === BankReconciliation::FINISHED) {
            return $query->where('rl.bank_reconciliation_id', $r->id);
        }

        return $query->where('j.date', '<=', $r->statement_date->toDateString())
            ->where(fn (Builder $q) => $q->whereNull('rl.id')->orWhere('rl.bank_reconciliation_id', $r->id));
    }
}
