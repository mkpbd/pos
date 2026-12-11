<?php

namespace App\Modules\Accounting\Application\Services;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\JournalLineDraft;
use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Accounting\Infrastructure\Models\JournalLine;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * ACC1: posts automatic journals. One source document → at most one journal per kind, written
 * in one transaction under an advisory lock on (organization, source_type, source_id); an
 * existing journal is left as it is (journals are append-only — a changed source is posted by
 * its own source type, e.g. sale_cancellation). Failures are recorded in
 * accounting_posting_failures (one row per source, cleared on success) and rethrown.
 */
class AutomaticPosting
{
    /** Largest rounding difference a rule's lines may have; it goes to suspense (and is logged). */
    public const ROUNDING_TOLERANCE = '0.05';

    public function __construct(
        private readonly PostingRules $rules,
        private readonly AccountingSettings $settings,
        private readonly ChartOfAccounts $chart,
        private readonly JournalWriter $writer,
    ) {}

    /**
     * Posts the source document, or does nothing when posting is off, the rule has nothing to
     * post, or the document is dated before posted_from ($from overrides it, e.g. a re-post).
     *
     * @return Journal|null the journal for the source (new or already there)
     */
    public function post(string $organizationId, string $sourceType, string $sourceId, ?string $from = null): ?Journal
    {
        try {
            $journal = $this->postOnce($organizationId, $sourceType, $sourceId, $from);
        } catch (Throwable $e) {
            $this->recordFailure($organizationId, $sourceType, $sourceId, $e);

            throw $e;
        }

        DB::table('accounting_posting_failures')->where('organization_id', $organizationId)
            ->where('source_type', $sourceType)->where('source_id', $sourceId)->delete();

        return $journal;
    }

    /**
     * Source documents of a type with no journal yet, dated on or after $from.
     */
    public function unposted(string $organizationId, string $sourceType, string $from): Builder
    {
        return DB::query()->fromSub($this->rules->get($sourceType)->candidates($organizationId, $from), 'c')
            ->select('c.source_id')
            ->whereNotExists(fn (Builder $q) => $q->from('journals as j')
                ->where('j.organization_id', $organizationId)
                ->where('j.source_type', $sourceType)
                ->whereColumn('j.source_id', 'c.source_id'));
    }

    /**
     * The posting failures (latest 200) and, per source type, how many documents on or after
     * posted_from have no journal yet.
     *
     * @return array{failures: list<array<string, mixed>>, unposted_counts: object, posted_from: string}
     */
    public function status(string $organizationId): array
    {
        $settings = $this->settings->get($organizationId);
        $from = $settings['posted_from'] ?? $this->settings->today($organizationId);

        $failures = DB::table('accounting_posting_failures')->where('organization_id', $organizationId)
            ->orderByDesc('last_attempt_at')->limit(200)
            ->get(['source_type', 'source_id', 'error', 'attempts', 'last_attempt_at'])
            ->map(fn ($f) => [
                'source_type' => $f->source_type,
                'source_id' => $f->source_id,
                'error' => $f->error,
                'attempts' => (int) $f->attempts,
                'last_attempt_at' => CarbonImmutable::parse($f->last_attempt_at)->toIso8601String(),
            ])->all();

        $counts = [];
        foreach (array_keys($this->rules->all()) as $type) {
            $counts[$type] = $this->unposted($organizationId, $type, $from)->count();
        }

        return ['failures' => $failures, 'unposted_counts' => (object) $counts, 'posted_from' => $from];
    }

    /**
     * Posts every unposted document of the organization (one type, or all), each in its own
     * transaction; a failing document is recorded and skipped.
     *
     * @return array{posted: int, failed: int}
     */
    public function backfill(string $organizationId, ?string $from = null, ?string $sourceType = null): array
    {
        $settings = $this->settings->get($organizationId);
        if (! $settings['posting_enabled']) {
            return ['posted' => 0, 'failed' => 0];
        }
        $from ??= $settings['posted_from'] ?? $this->settings->today($organizationId);
        $types = $sourceType === null ? array_keys($this->rules->all()) : [$this->rules->get($sourceType)->sourceType()];

        $posted = $failed = 0;
        foreach ($types as $type) {
            foreach ($this->unposted($organizationId, $type, $from)->pluck('source_id') as $sourceId) {
                try {
                    if ($this->post($organizationId, $type, (string) $sourceId, $from) !== null) {
                        $posted++;
                    }
                } catch (Throwable $e) {
                    report($e);
                    $failed++;
                }
            }
        }

        return ['posted' => $posted, 'failed' => $failed];
    }

    private function postOnce(string $organizationId, string $sourceType, string $sourceId, ?string $from): ?Journal
    {
        $settings = $this->settings->get($organizationId);
        if (! $settings['posting_enabled']) {
            return null;
        }

        $rule = $this->rules->get($sourceType);
        $cutoff = $from ?? $settings['posted_from'];

        // Everything — reading the source too — inside one transaction (a savepoint when nested),
        // so a failing query never leaves the caller's transaction aborted.
        return DB::transaction(function () use ($organizationId, $sourceType, $sourceId, $rule, $cutoff, $from) {
            DB::select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ["accounting:{$organizationId}:{$sourceType}:{$sourceId}"]);

            $draft = $rule->build($organizationId, $sourceId);
            if ($draft === null || ($cutoff !== null && $draft->date < $cutoff)) {
                return null;
            }

            $kind = $draft->isReversal() ? 'reversal' : $draft->kind;
            $existing = Journal::query()->withoutGlobalScopes()->where('organization_id', $organizationId)
                ->where('source_type', $sourceType)->where('source_id', $sourceId)->where('kind', $kind)->first();

            [$lines, $reverses] = $draft->isReversal()
                ? $this->reversedLines($organizationId, $draft, $from)
                : [$this->resolve($organizationId, $sourceType, $sourceId, $draft), null];
            if ($lines === null) {
                return null; // the reversed source was never posted: nothing to reverse
            }

            if ($existing !== null) {
                if (! $this->sameLines($existing, $lines)) {
                    Log::warning('accounting.posting.source_changed', ['organization_id' => $organizationId, 'source_type' => $sourceType, 'source_id' => $sourceId, 'journal' => $existing->number]);
                }

                return $existing;
            }

            return $this->writer->write($organizationId, [
                'branch_id' => $draft->branchId,
                'date' => $draft->date,
                'memo' => $draft->memo,
                'kind' => $kind,
                'source_type' => $sourceType,
                'source_id' => $sourceId,
                'source_number' => $draft->sourceNumber,
                'reverses_journal_id' => $reverses,
                // ACC2: never refused by the period lock — moved to the first open day.
                'automatic' => true,
            ], $lines);
        });
    }

    /**
     * The draft's lines with account ids; a rounding difference ≤ 0.05 goes to suspense.
     *
     * @return list<array{account_id: string, debit: string, credit: string, branch_id: ?string, description: ?string, party_type: ?string, party_id: ?string}>
     */
    private function resolve(string $organizationId, string $sourceType, string $sourceId, JournalDraft $draft): array
    {
        $lines = array_values(array_filter($draft->lines, fn (JournalLineDraft $l) => ! (Decimal::isZero($l->debit) && Decimal::isZero($l->credit))));
        $difference = Decimal::sub($draft->totalDebit(), $draft->totalCredit(), 2);
        if (! Decimal::isZero($difference)) {
            $absolute = Decimal::isNegative($difference) ? Decimal::negate($difference, 2) : $difference;
            if (Decimal::compare($absolute, self::ROUNDING_TOLERANCE) > 0) {
                throw new BusinessRuleViolation('JOURNAL_UNBALANCED', "The {$sourceType} journal does not balance (difference {$difference}).");
            }
            Log::warning('accounting.posting.rounding', ['organization_id' => $organizationId, 'source_type' => $sourceType, 'source_id' => $sourceId, 'difference' => $difference]);
            $lines[] = Decimal::isNegative($difference)
                ? JournalLineDraft::debit(SystemAccount::SUSPENSE, $absolute, $draft->branchId, 'Rounding difference')
                : JournalLineDraft::credit(SystemAccount::SUSPENSE, $absolute, $draft->branchId, 'Rounding difference');
        }

        $names = [];
        foreach ($lines as $line) {
            $names[$line->accountKey] ??= $line->accountName;
        }
        $keys = array_map(fn (JournalLineDraft $l) => $l->accountKey, $lines);
        // WAL1: a wallet purpose (mobile_bkash…) has no system account; unmapped it posts to its
        // fallback (mobile). Order: branch mapping, organization mapping, then the fallback's.
        $base = fn (string $key) => SystemAccount::FALLBACKS[$key] ?? $key;
        $ids = $this->chart->idsByKey($organizationId, array_map($base, $keys), $names);
        $wallets = array_values(array_unique(array_intersect($keys, array_keys(SystemAccount::FALLBACKS))));
        $own = $wallets === [] ? [] : $this->chart->organizationAccounts($organizationId, $wallets);
        // ACC3a: a money purpose mapped for the line's branch wins over the organization's account.
        $branchIds = $this->chart->branchAccounts($organizationId, array_values(array_unique([...$keys, ...array_map($base, $keys)])));
        $account = function (JournalLineDraft $l) use ($draft, $base, $ids, $own, $branchIds): string {
            $branch = (string) ($l->branchId ?? $draft->branchId);

            return $branchIds[$l->accountKey][$branch] ?? $own[$l->accountKey] ?? $branchIds[$base($l->accountKey)][$branch] ?? $ids[$base($l->accountKey)];
        };

        return array_map(fn (JournalLineDraft $l) => [
            'account_id' => $account($l),
            'debit' => $l->debit,
            'credit' => $l->credit,
            'branch_id' => $l->branchId ?? $draft->branchId,
            'description' => $l->description,
            'party_type' => $l->partyType,
            'party_id' => $l->partyId,
        ], $lines);
    }

    /**
     * The reversed source's journal lines with debit and credit swapped (posting that source
     * first if its job has not run yet), or [null, null] when it has nothing posted.
     *
     * @return array{0: ?list<array<string, ?string>>, 1: ?string}
     */
    private function reversedLines(string $organizationId, JournalDraft $draft, ?string $from): array
    {
        $original = $this->postedJournal($organizationId, (string) $draft->reversesSourceType, (string) $draft->reversesSourceId)
            ?? $this->post($organizationId, (string) $draft->reversesSourceType, (string) $draft->reversesSourceId, $from);
        if ($original === null) {
            return [null, null];
        }

        $lines = JournalLine::query()->withoutGlobalScopes()->where('journal_id', $original->id)->orderBy('position')->get()
            ->map(fn (JournalLine $l) => [
                'account_id' => $l->account_id,
                'debit' => (string) $l->credit,
                'credit' => (string) $l->debit,
                'branch_id' => $l->branch_id,
                'description' => $l->description,
                'party_type' => $l->party_type,
                'party_id' => $l->party_id,
            ])->all();

        return [$lines, $original->id];
    }

    private function postedJournal(string $organizationId, string $sourceType, string $sourceId): ?Journal
    {
        return Journal::query()->withoutGlobalScopes()->where('organization_id', $organizationId)
            ->where('source_type', $sourceType)->where('source_id', $sourceId)->where('kind', 'post')->first();
    }

    /**
     * @param  list<array<string, ?string>>  $lines
     */
    private function sameLines(Journal $journal, array $lines): bool
    {
        $key = fn (array $l) => implode('|', [$l['account_id'], Decimal::round((string) $l['debit'], 2), Decimal::round((string) $l['credit'], 2), $l['branch_id'] ?? '', $l['party_id'] ?? '']);
        $existing = JournalLine::query()->withoutGlobalScopes()->where('journal_id', $journal->id)->get()
            ->map(fn (JournalLine $l) => $key($l->only(['account_id', 'debit', 'credit', 'branch_id', 'party_id'])))->sort()->values()->all();
        $new = collect($lines)->map($key)->sort()->values()->all();

        return $existing === $new;
    }

    private function recordFailure(string $organizationId, string $sourceType, string $sourceId, Throwable $e): void
    {
        try {
            DB::statement(<<<'SQL'
                INSERT INTO accounting_posting_failures (id, organization_id, source_type, source_id, error, attempts, last_attempt_at)
                VALUES (?, ?, ?, ?, ?, 1, ?)
                ON CONFLICT (organization_id, source_type, source_id)
                DO UPDATE SET error = EXCLUDED.error, attempts = accounting_posting_failures.attempts + 1, last_attempt_at = EXCLUDED.last_attempt_at
            SQL, [(string) Str::uuid7(), $organizationId, $sourceType, $sourceId, mb_substr($e->getMessage(), 0, 2000), now()->utc()]);
        } catch (Throwable $recordError) {
            report($recordError);
        }
    }
}
