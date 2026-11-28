<?php

namespace App\Modules\Accounting\Application\Actions;

use App\Modules\Accounting\Application\Services\JournalWriter;
use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Accounting\Infrastructure\Models\JournalLine;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Support\Facades\DB;

/**
 * ACC1: reverses a manual journal with its exact opposite (debits ↔ credits), once. Automatic
 * journals are corrected by their source documents (re-post / cancellation), never by hand;
 * opening journals are replaced through SetOpeningBalances (which uses this with $allowOpening).
 */
class ReverseJournal
{
    public function __construct(
        private readonly JournalWriter $writer,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @throws BusinessRuleViolation JOURNAL_NOT_REVERSIBLE, JOURNAL_ALREADY_REVERSED
     */
    public function __invoke(TenantUser $actor, Journal $journal, string $date, ?string $memo = null, bool $allowOpening = false): Journal
    {
        return DB::transaction(function () use ($actor, $journal, $date, $memo, $allowOpening) {
            $original = Journal::query()->whereKey($journal->id)->lockForUpdate()->firstOrFail();
            if ($original->kind !== 'manual' && ! ($allowOpening && $original->kind === 'opening')) {
                throw new BusinessRuleViolation('JOURNAL_NOT_REVERSIBLE', 'Only manual journals can be reversed; automatic journals follow their documents.');
            }
            if (Journal::query()->where('reverses_journal_id', $original->id)->exists()) {
                throw new BusinessRuleViolation('JOURNAL_ALREADY_REVERSED', "Journal {$original->number} is already reversed.");
            }

            $lines = JournalLine::query()->where('journal_id', $original->id)->orderBy('position')->get()
                ->map(fn (JournalLine $l) => [
                    'account_id' => $l->account_id,
                    'debit' => (string) $l->credit,
                    'credit' => (string) $l->debit,
                    'branch_id' => $l->branch_id,
                    'description' => $l->description,
                    'party_type' => $l->party_type,
                    'party_id' => $l->party_id,
                ])->all();

            $reversal = $this->writer->write($original->organization_id, [
                'branch_id' => $original->branch_id,
                'date' => $date,
                'memo' => $memo ?? "Reversal of {$original->number}",
                'kind' => 'reversal',
                'reverses_journal_id' => $original->id,
                'created_by' => (string) $actor->getAuthIdentifier(),
            ], $lines);

            $this->audit->record('accounting.journal_reversed', $reversal, new: [
                'number' => $reversal->number, 'reverses' => $original->number, 'date' => $date,
            ]);

            return $reversal;
        });
    }
}
