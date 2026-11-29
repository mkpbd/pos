<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1b: a register session closed with a variance (counted − expected cash), dated on the
 * local closing day:
 *   over:  Dr cash / Cr cash_over_short
 *   short: Dr cash_over_short / Cr cash
 * Nothing when the drawer was exact.
 */
final class RegisterCloseRule implements PostingRule
{
    public function __construct(private readonly RuleSupport $support) {}

    public function sourceType(): string
    {
        return 'register_close';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        $session = $this->closed($organizationId)->where('id', $sourceId)->first(['id', 'branch_id', 'number', 'variance', 'closed_at']);
        if ($session === null || $session->closed_at === null) {
            return null;
        }

        // LineSet turns a shortage (negative variance) into the reverse lines.
        return (new LineSet($session->branch_id))
            ->debit(SystemAccount::CASH, (string) $session->variance, 'Drawer count difference')
            ->credit(SystemAccount::CASH_OVER_SHORT, (string) $session->variance, 'Drawer count difference')
            ->draft($this->support->localDate($organizationId, $session->closed_at), "Register close {$session->number}", $session->number);
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return $this->closed($organizationId)
            ->where('closed_at', '>=', $this->support->dayStart($organizationId, $fromDate))
            ->where('variance', '<>', 0)
            ->select('id as source_id');
    }

    private function closed(string $organizationId): Builder
    {
        return DB::table('cash_register_sessions')->where('organization_id', $organizationId)->where('status', 'closed');
    }
}
