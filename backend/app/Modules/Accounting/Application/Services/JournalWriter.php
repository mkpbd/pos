<?php

namespace App\Modules\Accounting\Application\Services;

use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Accounting\Infrastructure\Models\JournalLine;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use LogicException;

/**
 * ACC1: the only writer of journals. Checks the journal in code (at least two lines, each a
 * positive debit or credit, Σ debit = Σ credit), numbers it JV-000001 per organization and
 * inserts it with its lines; the deferred constraint trigger checks the balance again, here
 * (SET CONSTRAINTS … IMMEDIATE) and at commit. Must run inside the caller's transaction.
 *
 * ACC2: the period lock is enforced here and only here. A journal dated on or before
 * accounting_settings.locked_through is refused (PERIOD_LOCKED) — manual, opening, transfer and
 * user reversal journals — unless the caller marks it `automatic` (AutomaticPosting, the posting
 * rules): those are never refused, they are dated the first open day, keep the document's own
 * day in document_date and say so in the memo.
 */
class JournalWriter
{
    public function __construct(
        private readonly SequenceGenerator $sequences,
        private readonly AccountingSettings $settings,
    ) {}

    /**
     * @param  array{branch_id?: ?string, date: string, memo: string, kind: string, source_type?: ?string, source_id?: ?string, source_number?: ?string, reverses_journal_id?: ?string, created_by?: ?string, automatic?: bool}  $journal
     * @param  list<array{account_id: string, debit: string, credit: string, branch_id?: ?string, description?: ?string, party_type?: ?string, party_id?: ?string}>  $lines
     *
     * @throws BusinessRuleViolation JOURNAL_UNBALANCED, PERIOD_LOCKED
     */
    public function write(string $organizationId, array $journal, array $lines): Journal
    {
        if (DB::transactionLevel() === 0) {
            throw new LogicException('Journals must be written inside a database transaction.');
        }
        self::assertBalanced($lines);

        $date = $journal['date'];
        $memo = $journal['memo'];
        $documentDate = null;
        $lockedThrough = $this->settings->lockedThrough($organizationId);
        if ($lockedThrough !== null && $date <= $lockedThrough) {
            if (! ($journal['automatic'] ?? false)) {
                throw new BusinessRuleViolation('PERIOD_LOCKED', "The books are locked through {$lockedThrough}; date the journal after it.", ['locked_through' => $lockedThrough]);
            }
            $documentDate = $date;
            $date = CarbonImmutable::createFromFormat('!Y-m-d', $lockedThrough)->addDay()->toDateString();
            $suffix = " (document date {$documentDate})";
            $memo = mb_substr($memo, 0, 255 - mb_strlen($suffix)).$suffix;
        }

        $entry = Journal::query()->create([
            'organization_id' => $organizationId,
            'branch_id' => $journal['branch_id'] ?? null,
            'number' => $this->sequences->next($organizationId, 'journal', 'JV-'),
            'date' => $date,
            'document_date' => $documentDate,
            'memo' => mb_substr($memo, 0, 255),
            'source_type' => $journal['source_type'] ?? null,
            'source_id' => $journal['source_id'] ?? null,
            'source_number' => isset($journal['source_number']) ? mb_substr($journal['source_number'], 0, 60) : null,
            'kind' => $journal['kind'],
            'reverses_journal_id' => $journal['reverses_journal_id'] ?? null,
            'created_by' => $journal['created_by'] ?? null,
            'created_at' => now(),
        ]);

        foreach (array_values($lines) as $position => $line) {
            JournalLine::query()->create([
                'journal_id' => $entry->id,
                'organization_id' => $organizationId,
                'account_id' => $line['account_id'],
                'branch_id' => $line['branch_id'] ?? null,
                'debit' => Decimal::round($line['debit'], 2),
                'credit' => Decimal::round($line['credit'], 2),
                'description' => isset($line['description']) ? mb_substr($line['description'], 0, 255) : null,
                'party_type' => $line['party_type'] ?? null,
                'party_id' => $line['party_id'] ?? null,
                'position' => $position,
            ]);
        }

        // Run the deferred balance check now (a clear error inside the action, not at commit).
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('SET CONSTRAINTS journals_balanced, journal_lines_balanced IMMEDIATE');
            DB::statement('SET CONSTRAINTS journals_balanced, journal_lines_balanced DEFERRED');
        }

        return $entry;
    }

    /**
     * @param  list<array{debit: string, credit: string}>  $lines
     *
     * @throws BusinessRuleViolation JOURNAL_UNBALANCED
     */
    public static function assertBalanced(array $lines): void
    {
        $debit = $credit = '0.00';
        foreach ($lines as $line) {
            $d = Decimal::round((string) $line['debit'], 2);
            $c = Decimal::round((string) $line['credit'], 2);
            if (Decimal::isNegative($d) || Decimal::isNegative($c) || Decimal::isZero($d) === Decimal::isZero($c)) {
                throw new BusinessRuleViolation('JOURNAL_UNBALANCED', 'Each journal line has either a debit or a credit, greater than zero.');
            }
            $debit = Decimal::add($debit, $d, 2);
            $credit = Decimal::add($credit, $c, 2);
        }

        if (count($lines) < 2) {
            throw new BusinessRuleViolation('JOURNAL_UNBALANCED', 'A journal needs at least two lines.');
        }
        if (Decimal::compare($debit, $credit) !== 0) {
            throw new BusinessRuleViolation('JOURNAL_UNBALANCED', "Debits ({$debit}) and credits ({$credit}) must be equal.");
        }
    }
}
