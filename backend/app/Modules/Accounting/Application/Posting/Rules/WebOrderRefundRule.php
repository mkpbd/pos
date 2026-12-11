<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1b: one web order refund paid out — a payments-ledger `online_order_refund` entry (a paid
 * order cancelled with a refund, or a web return refunded), dated on its local day:
 *   Dr receivables (party: the customer) / Cr the money account of the method
 * What the refund settles is posted by its own document: the return (web_order_return) credits
 * receivables; a cancelled undelivered order was never invoiced, so the refund just pays back
 * the advance its payment left on receivables.
 */
final class WebOrderRefundRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'web_order_refund';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $entry = $this->entries($organizationId)->where('id', $sourceId)
            ->first(['id', 'branch_id', 'method', 'wallet', 'amount', 'customer_id', 'source_number', 'created_at']);
        if ($entry === null) {
            return null;
        }
        $party = $entry->customer_id !== null ? 'customer' : null;

        return (new LineSet($entry->branch_id))
            ->debit(SystemAccount::RECEIVABLES, (string) $entry->amount, 'Web order refund', $party, $entry->customer_id)
            ->credit($this->support->moneyAccount($entry->method, 'web_order_refund', $entry->id, $entry->wallet), (string) $entry->amount, 'Refund: '.SaleRule::label($entry->method, $entry->wallet))
            ->draft($this->support->localDate($organizationId, $entry->created_at), "Web order refund {$entry->source_number}", $entry->source_number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->entries($organizationId)
            ->where('created_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->select('id as source_id');
    }

    private function entries(string $organizationId): Builder
    {
        return DB::table('payments')->where('organization_id', $organizationId)
            ->where('source_type', 'online_order_refund')->where('direction', 'out');
    }
}
