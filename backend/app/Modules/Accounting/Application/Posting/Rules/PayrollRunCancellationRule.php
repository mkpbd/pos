<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * HR2: an approved payroll run cancelled before any payment — the exact reverse of its
 * payroll_run journal, dated on the local cancellation day.
 */
final class PayrollRunCancellationRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'payroll_run_cancellation';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $run = $this->cancelled($organizationId)->where('id', $sourceId)->first(['id', 'branch_id', 'number', 'cancelled_at']);
        if ($run === null) {
            return null;
        }

        return JournalDraft::reversalOf('payroll_run', $run->id, $this->support->localDate($organizationId, $run->cancelled_at), "Cancellation of payroll {$run->number}", $run->branch_id, $run->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->cancelled($organizationId)
            ->where('payroll_runs.cancelled_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->where(fn (Builder $q) => $q->where('payroll_runs.period', '>=', substr($fromDate, 0, 7))
                ->orWhereExists(fn (Builder $j) => $j->selectRaw('1')->from('journals')
                    ->whereColumn('journals.organization_id', 'payroll_runs.organization_id')
                    ->where('journals.source_type', 'payroll_run')
                    ->whereColumn('journals.source_id', 'payroll_runs.id')
                    ->where('journals.kind', 'post')))
            ->select('payroll_runs.id as source_id');
    }

    private function cancelled(string $organizationId): Builder
    {
        return DB::table('payroll_runs')->where('payroll_runs.organization_id', $organizationId)
            ->where('payroll_runs.status', 'cancelled')->whereNotNull('payroll_runs.approved_at')->whereNotNull('payroll_runs.cancelled_at');
    }
}
