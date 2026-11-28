<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A posted stocktake, dated on its local posting day: the value of the stock adjustment it
 * posted, like an adjustment (found: Dr inventory / Cr inventory_adjustments; missing:
 * Dr inventory_adjustments / Cr inventory). A stocktake that changed nothing posts nothing.
 */
final class StocktakeRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'stocktake';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $stocktake = $this->stocktakes($organizationId)->where('id', $sourceId)
            ->first(['id', 'branch_id', 'number', 'adjustment_id', 'posted_at']);
        if ($stocktake === null) {
            return null;
        }

        return StockAdjustmentRule::lines($stocktake->adjustment_id, $stocktake->branch_id)
            ->draft($this->support->localDate($organizationId, $stocktake->posted_at), "Stocktake {$stocktake->number}", $stocktake->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->stocktakes($organizationId)
            ->where('posted_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->whereExists(StockAdjustmentRule::valued('stocktakes.adjustment_id'))
            ->select('id as source_id');
    }

    private function stocktakes(string $organizationId): Builder
    {
        return DB::table('stocktakes')->where('organization_id', $organizationId)
            ->where('status', 'posted')->whereNotNull('adjustment_id')->whereNotNull('posted_at');
    }
}
