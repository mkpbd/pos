<?php

namespace App\Modules\Accounting\Application\Queries;

use App\Modules\Accounting\Domain\AccountType;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1: debit / credit totals per account from the journal lines (aggregated in the database),
 * by journal date and branch scope.
 */
class AccountBalances
{
    /**
     * @param  list<string>|null  $branchIds  null = whole organization
     * @param  string|null  $from  first day (inclusive), null = since the beginning
     * @param  string|null  $to  last day (inclusive), null = up to today and beyond
     * @return array<string, array{debit: string, credit: string}> account id => totals
     */
    public function totals(string $organizationId, ?array $branchIds, ?string $from, ?string $to): array
    {
        return $this->lines($organizationId, $branchIds, $from, $to)
            ->groupBy('l.account_id')
            ->selectRaw('l.account_id, SUM(l.debit) as debit, SUM(l.credit) as credit')
            ->get()
            ->mapWithKeys(fn ($r) => [(string) $r->account_id => ['debit' => Decimal::round((string) $r->debit, 2), 'credit' => Decimal::round((string) $r->credit, 2)]])
            ->all();
    }

    /**
     * Journal lines joined to their journal, scoped.
     *
     * @param  list<string>|null  $branchIds
     */
    public function lines(string $organizationId, ?array $branchIds, ?string $from, ?string $to): Builder
    {
        return DB::table('journal_lines as l')
            ->join('journals as j', 'j.id', '=', 'l.journal_id')
            ->where('l.organization_id', $organizationId)
            ->when($branchIds !== null, fn (Builder $q) => $q->whereIn('l.branch_id', $branchIds))
            ->when($from !== null, fn (Builder $q) => $q->where('j.date', '>=', $from))
            ->when($to !== null, fn (Builder $q) => $q->where('j.date', '<=', $to));
    }

    /** The balance on the account's normal side (debit − credit for assets / expenses, else credit − debit). */
    public static function balance(string $type, string $debit, string $credit): string
    {
        return AccountType::isDebitNormal($type) ? Decimal::sub($debit, $credit, 2) : Decimal::sub($credit, $debit, 2);
    }
}
