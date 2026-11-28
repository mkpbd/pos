<?php

namespace App\Modules\Accounting\Application\Actions;

use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Application\Services\JournalWriter;
use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Support\Facades\DB;

/**
 * ACC1: a manual journal — at least two lines on active accounts that balance (JOURNAL_UNBALANCED).
 */
class PostManualJournal
{
    public function __construct(
        private readonly AccountingSettings $settings,
        private readonly ManualLines $manualLines,
        private readonly JournalWriter $writer,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{date: string, memo: string, branch_id?: ?string, lines: list<array<string, mixed>>}  $data
     *
     * @throws BusinessRuleViolation JOURNAL_UNBALANCED, ACCOUNT_INACTIVE
     */
    public function __invoke(TenantUser $actor, string $organizationId, array $data): Journal
    {
        $this->settings->get($organizationId);
        $branchId = $data['branch_id'] ?? null;
        $lines = $this->manualLines->resolve($organizationId, $data['lines'], $branchId);

        return DB::transaction(function () use ($actor, $organizationId, $data, $branchId, $lines) {
            $journal = $this->writer->write($organizationId, [
                'branch_id' => $branchId,
                'date' => $data['date'],
                'memo' => trim($data['memo']),
                'kind' => 'manual',
                'created_by' => (string) $actor->getAuthIdentifier(),
            ], $lines);

            $this->audit->record('accounting.journal_posted', $journal, new: [
                'number' => $journal->number, 'date' => $data['date'], 'memo' => $journal->memo, 'lines' => count($lines),
            ]);

            return $journal;
        });
    }
}
