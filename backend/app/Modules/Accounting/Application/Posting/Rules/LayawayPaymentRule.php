<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * LAY1: one layaway_payments row of a kind (append-only), dated on its local day, on the
 * layaway's branch. Deposits are a customer liability on store_credit (customer deposits),
 * like store-credit advances; the pickup sale's `layaway` tender clears it (SaleRule).
 */
abstract class LayawayPaymentRule implements PostingRule
{
    public function __construct(protected readonly RuleSupport $support) {}

    /** The layaway_payments.kind this rule posts. */
    abstract protected function kind(): string;

    abstract protected function memo(): string;

    abstract protected function lines(LineSet $lines, object $row): void;

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $row = $this->rows($organizationId)->where('p.id', $sourceId)
            ->first(['p.id', 'p.method', 'p.wallet', 'p.amount', 'p.created_at', 'l.number', 'l.branch_id', 'l.customer_id']);
        if ($row === null) {
            return null;
        }

        $lines = new LineSet($row->branch_id);
        $this->lines($lines, $row);

        return $lines->draft($this->support->localDate($organizationId, $row->created_at), "{$this->memo()} {$row->number}", $row->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->rows($organizationId)
            ->where('p.created_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->select('p.id as source_id');
    }

    private function rows(string $organizationId): Builder
    {
        return DB::table('layaway_payments as p')->join('layaways as l', 'l.id', '=', 'p.layaway_id')
            ->where('p.organization_id', $organizationId)->where('p.kind', $this->kind());
    }
}
