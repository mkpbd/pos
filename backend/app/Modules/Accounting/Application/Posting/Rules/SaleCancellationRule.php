<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A cancelled till sale: the exact reverse of the sale's journal (kind reversal), dated on the
 * local cancellation day. AutomaticPosting posts the sale first when its job has not run yet; a
 * sale that is never posted (sold before the posting window) has nothing to reverse, so its
 * cancellation is no candidate either.
 */
final class SaleCancellationRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'sale_cancellation';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $sale = DB::table('sales')->where('organization_id', $organizationId)->where('id', $sourceId)
            ->where('status', 'cancelled')->whereNotNull('cancelled_at')
            ->first(['id', 'branch_id', 'number', 'cancelled_at']);
        if ($sale === null) {
            return null;
        }

        return JournalDraft::reversalOf('sale', $sale->id, $this->support->localDate($organizationId, $sale->cancelled_at), "Cancellation of sale {$sale->number}", $sale->branch_id, $sale->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::table('sales')->where('organization_id', $organizationId)
            ->where('status', 'cancelled')
            ->where('cancelled_at', '>=', $from = $this->support->dayStart($organizationId, $fromDate))
            ->where(fn (Builder $q) => $q->where('total', '<>', 0)->orWhere('cost_total', '<>', 0))
            // Only sales that are (or will be) posted: sold in the window, or posted already.
            ->where(fn (Builder $q) => $q->where('sold_at', '>=', $from)
                ->orWhereExists(fn (Builder $j) => $j->selectRaw('1')->from('journals')
                    ->whereColumn('journals.organization_id', 'sales.organization_id')
                    ->where('journals.source_type', 'sale')
                    ->whereColumn('journals.source_id', 'sales.id')
                    ->where('journals.kind', 'post')))
            ->select('sales.id as source_id');
    }
}
