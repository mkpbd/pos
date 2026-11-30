<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Closure;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * A posted stock adjustment, dated on its local day. Each line's value is |quantity| × its
 * stored unit cost (rounded to the cent per line):
 *   increases: Dr inventory / Cr inventory_adjustments (reason "opening": Cr opening_equity)
 *   decreases: Dr inventory_adjustments / Cr inventory
 * The adjustment a stocktake posts belongs to the stocktake's journal (StocktakeRule).
 * SC6: only posted adjustments; a write-off approved later is dated on its approval day.
 */
final class StockAdjustmentRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'stock_adjustment';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $adjustment = $this->adjustments($organizationId)->where('a.id', $sourceId)
            ->first(['a.id', 'a.branch_id', 'a.number', 'a.reason', 'a.created_at', 'a.approved_at']);
        if ($adjustment === null) {
            return null;
        }

        return self::lines($adjustment->id, $adjustment->branch_id, $adjustment->reason === 'opening')
            ->draft($this->support->localDate($organizationId, $adjustment->approved_at ?? $adjustment->created_at), "Stock adjustment {$adjustment->number}", $adjustment->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->adjustments($organizationId)
            ->whereRaw('coalesce(a.approved_at, a.created_at) >= ?', [$this->support->dayStart($organizationId, $fromDate)])
            ->whereExists(self::valued('a.id'))
            ->select('a.id as source_id');
    }

    /**
     * The value of an adjustment's lines: increases and decreases, each in total.
     */
    public static function lines(string $adjustmentId, ?string $branchId, bool $opening = false): LineSet
    {
        $increase = '0.00';
        $decrease = '0.00';
        foreach (DB::table('stock_adjustment_lines')->where('stock_adjustment_id', $adjustmentId)->orderBy('id')->get(['quantity', 'unit_cost']) as $line) {
            $quantity = (string) $line->quantity;
            $value = Decimal::mul(Decimal::isNegative($quantity) ? Decimal::negate($quantity, 3) : $quantity, (string) $line->unit_cost, 2);
            if (Decimal::isNegative($quantity)) {
                $decrease = Decimal::add($decrease, $value, 2);
            } else {
                $increase = Decimal::add($increase, $value, 2);
            }
        }

        return (new LineSet($branchId))
            ->debit(SystemAccount::INVENTORY, $increase, $opening ? 'Opening stock' : 'Stock found')
            ->credit($opening ? SystemAccount::OPENING_EQUITY : SystemAccount::INVENTORY_ADJUSTMENTS, $increase, $opening ? 'Opening stock' : 'Stock found')
            ->debit(SystemAccount::INVENTORY_ADJUSTMENTS, $decrease, 'Stock lost')
            ->credit(SystemAccount::INVENTORY, $decrease, 'Stock lost');
    }

    /**
     * WHERE EXISTS: the adjustment ($column) has a line worth at least a cent (as lines() values it).
     *
     * @return Closure(Builder): Builder
     */
    public static function valued(string $column): Closure
    {
        return fn (Builder $q) => $q->selectRaw('1')->from('stock_adjustment_lines as v')
            ->whereColumn('v.stock_adjustment_id', $column)
            ->whereRaw('round(abs(v.quantity) * v.unit_cost, 2) <> 0');
    }

    private function adjustments(string $organizationId): Builder
    {
        return DB::table('stock_adjustments as a')
            ->where('a.organization_id', $organizationId)
            ->where('a.status', 'posted')
            ->whereNotExists(fn (Builder $q) => $q->selectRaw('1')->from('stocktakes as t')->whereColumn('t.adjustment_id', 'a.id'));
    }
}
