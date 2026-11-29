<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1b: cash put into or taken out of a register drawer without a sale (a payments-ledger row
 * of type cash_in / cash_out; the journal's source is that row, its number the session's).
 * A transfer, never income or expense — even when the reason is one (expenses are recorded
 * through Expenses):
 *   cash_in:  Dr cash / Cr cash_transfers
 *   cash_out: Dr cash_transfers / Cr cash
 */
abstract class CashMovementRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $movement = $this->movements($organizationId)->where('id', $sourceId)
            ->first(['id', 'branch_id', 'amount', 'source_number', 'description', 'created_at']);
        if ($movement === null) {
            return null;
        }

        $in = $this->sourceType() === 'cash_in';
        $lines = new LineSet($movement->branch_id);
        $lines->debit($in ? SystemAccount::CASH : SystemAccount::CASH_TRANSFERS, (string) $movement->amount, $movement->description)
            ->credit($in ? SystemAccount::CASH_TRANSFERS : SystemAccount::CASH, (string) $movement->amount, $movement->description);

        return $lines->draft($this->support->localDate($organizationId, $movement->created_at), ($in ? 'Cash in' : 'Cash out').", session {$movement->source_number}", $movement->source_number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->movements($organizationId)
            ->where('created_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->select('id as source_id');
    }

    private function movements(string $organizationId): Builder
    {
        return DB::table('payments')->where('organization_id', $organizationId)->where('source_type', $this->sourceType());
    }
}
