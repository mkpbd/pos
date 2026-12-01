<?php

namespace App\Modules\Reports\Application\Support;

use App\Modules\Reports\Application\ReportContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1: per-account debit / credit totals from the Accounting module's journals (read-only),
 * for the accounting reports (trial balance, balance sheet, ledger P&L). Lines without a branch
 * (manual / opening journals) count only when the report covers every branch.
 */
final class JournalBalances
{
    /**
     * Accounts of the organization with their totals for journal dates in [$from, $to].
     *
     * @return list<object{id: string, code: string, name: string, type: string, system_key: ?string, debit: string, credit: string}>
     */
    public static function accounts(ReportContext $context, ?string $from, ?string $to): array
    {
        if ($from === null && $to !== null) {
            $totals = self::upTo($context, $to);
        } else {
            $totals = DB::table('journal_lines as l')
                ->join('journals as j', 'j.id', '=', 'l.journal_id')
                ->where('l.organization_id', $context->organizationId)
                ->when($from !== null, fn ($q) => $q->where('j.date', '>=', $from))
                ->when($to !== null, fn ($q) => $q->where('j.date', '<=', $to))
                ->groupBy('l.account_id')
                ->selectRaw('l.account_id, SUM(l.debit) as debit, SUM(l.credit) as credit');
            $context->scopeBranches($totals, 'l.branch_id');
        }

        return DB::table('accounts as a')
            ->joinSub($totals, 't', 't.account_id', '=', 'a.id')
            ->where('a.organization_id', $context->organizationId)
            ->orderBy('a.code')
            ->get(['a.id', 'a.code', 'a.name', 'a.type', 'a.system_key', 't.debit', 't.credit'])
            ->map(function ($a) {
                $a->debit = Sql::money($a->debit);
                $a->credit = Sql::money($a->credit);

                return $a;
            })->all();
    }

    /**
     * H2a: totals up to $to as every line of the scope minus the lines dated after $to — one pass
     * over the lines without joining every journal for its date (usually nothing is dated after
     * "as of"). An account is listed when it has a line up to $to, as with the join.
     */
    private static function upTo(ReportContext $context, string $to): Builder
    {
        $all = DB::table('journal_lines as l')->where('l.organization_id', $context->organizationId)
            ->selectRaw('l.account_id, l.debit, l.credit, 1 AS n');
        $after = DB::table('journal_lines as l')->join('journals as j', 'j.id', '=', 'l.journal_id')
            ->where('l.organization_id', $context->organizationId)->where('j.date', '>', $to)
            ->selectRaw('l.account_id, -l.debit AS debit, -l.credit AS credit, -1 AS n');
        $context->scopeBranches($all, 'l.branch_id');
        $context->scopeBranches($after, 'l.branch_id');

        return DB::query()->fromSub($all->unionAll($after), 'x')
            ->groupBy('x.account_id')->havingRaw('SUM(x.n) > 0')
            ->selectRaw('x.account_id, SUM(x.debit) as debit, SUM(x.credit) as credit');
    }

    /** Balance on the normal side: debit − credit for assets / expenses, else credit − debit. */
    public static function balance(object $account): string
    {
        return in_array($account->type, ['asset', 'expense'], true)
            ? Decimal::sub($account->debit, $account->credit, 2)
            : Decimal::sub($account->credit, $account->debit, 2);
    }

    /** First day of the fiscal year containing $date (accounting_settings, default July). */
    public static function fiscalYearStart(string $organizationId, string $date): string
    {
        $month = (int) (DB::table('accounting_settings')->where('organization_id', $organizationId)->value('fiscal_year_start_month') ?? 7);
        $day = CarbonImmutable::createFromFormat('!Y-m-d', $date);
        $start = $day->setDate($day->year, $month, 1);

        return ($start->greaterThan($day) ? $start->subYear() : $start)->toDateString();
    }

    /** Income − expenses (net profit) of the given accounts. */
    public static function profit(array $accounts): string
    {
        $profit = '0.00';
        foreach ($accounts as $a) {
            if ($a->type === 'income' || $a->type === 'expense') {
                $profit = Decimal::add($profit, Decimal::sub($a->credit, $a->debit, 2), 2);
            }
        }

        return $profit;
    }
}
