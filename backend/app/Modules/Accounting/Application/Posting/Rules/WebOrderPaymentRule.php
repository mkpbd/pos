<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1b: one web order payment — a payments-ledger `online_order` entry (bank transfer or
 * Send Money confirmed, a Send Money claim confirmed, a COD payment recorded by hand), dated on
 * its local day. Before delivery it is a customer advance (a credit on receivables).
 *   Dr the money account of the method / Cr receivables (party: the customer)
 * A COD payment recorded through a courier remittance is posted by the remittance
 * (cod_remittance: net money + courier fee), not here. A hand-recorded COD payment has no
 * money account of its own (`cash_on_delivery`): suspense, logged.
 */
final class WebOrderPaymentRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'web_order_payment';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $entry = $this->entries($organizationId)->where('p.id', $sourceId)
            ->first(['p.id', 'p.branch_id', 'p.method', 'p.wallet', 'p.amount', 'p.customer_id', 'p.source_number', 'p.created_at']);
        if ($entry === null) {
            return null;
        }
        $party = $entry->customer_id !== null ? 'customer' : null;

        return (new LineSet($entry->branch_id))
            ->debit($this->support->moneyAccount($entry->method, 'web_order_payment', $entry->id, $entry->wallet), (string) $entry->amount, SaleRule::label($entry->method, $entry->wallet))
            ->credit(SystemAccount::RECEIVABLES, (string) $entry->amount, 'Web order payment', $party, $entry->customer_id)
            ->draft($this->support->localDate($organizationId, $entry->created_at), "Payment of web order {$entry->source_number}", $entry->source_number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->entries($organizationId)
            ->where('p.created_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->select('p.id as source_id');
    }

    private function entries(string $organizationId): Builder
    {
        return DB::table('payments as p')->where('p.organization_id', $organizationId)
            ->where('p.source_type', 'online_order')->where('p.direction', 'in')
            ->where(fn (Builder $q) => $q->where('p.method', '<>', 'cash_on_delivery')
                ->orWhereNotExists(fn (Builder $r) => $r->selectRaw('1')->from('cod_remittance_lines as rl')
                    ->where('rl.organization_id', $organizationId)
                    // WD1: a deleted order's line keeps only its number.
                    ->where(fn (Builder $m) => $m->whereColumn('rl.order_id', 'p.source_id')
                        ->orWhere(fn (Builder $n) => $n->whereNull('rl.order_id')->whereColumn('rl.order_number', 'p.source_number')))));
    }
}
