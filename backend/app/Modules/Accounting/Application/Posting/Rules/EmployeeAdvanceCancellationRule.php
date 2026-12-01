<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * HR2: a cancelled employee advance / loan (nothing was recovered) — the exact reverse of its
 * employee_advance journal, dated on the local cancellation day.
 */
final class EmployeeAdvanceCancellationRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'employee_advance_cancellation';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $advance = $this->cancelled($organizationId)->where('id', $sourceId)->first(['id', 'branch_id', 'number', 'cancelled_at']);
        if ($advance === null) {
            return null;
        }

        return JournalDraft::reversalOf('employee_advance', $advance->id, $this->support->localDate($organizationId, $advance->cancelled_at), "Cancellation of advance {$advance->number}", $advance->branch_id, $advance->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->cancelled($organizationId)
            ->where('employee_advances.cancelled_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->where(fn (Builder $q) => $q->where('employee_advances.given_on', '>=', $fromDate)
                ->orWhereExists(fn (Builder $j) => $j->selectRaw('1')->from('journals')
                    ->whereColumn('journals.organization_id', 'employee_advances.organization_id')
                    ->where('journals.source_type', 'employee_advance')
                    ->whereColumn('journals.source_id', 'employee_advances.id')
                    ->where('journals.kind', 'post')))
            ->select('employee_advances.id as source_id');
    }

    private function cancelled(string $organizationId): Builder
    {
        return DB::table('employee_advances')->where('employee_advances.organization_id', $organizationId)
            ->where('employee_advances.status', 'cancelled')->whereNotNull('employee_advances.cancelled_at');
    }
}
