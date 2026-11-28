<?php

namespace App\Modules\Accounting\Application\Actions;

use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Application\Services\ChartOfAccounts;
use App\Modules\Accounting\Application\Services\JournalWriter;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;

/**
 * ACC1: opening balances by account as one `opening` journal (per branch, or for the whole
 * organization), balanced against Opening balance equity (3020). Setting them again reverses
 * the opening journal in force and posts the new one (journals are append-only).
 */
class SetOpeningBalances
{
    public function __construct(
        private readonly AccountingSettings $settings,
        private readonly ChartOfAccounts $chart,
        private readonly ManualLines $manualLines,
        private readonly JournalWriter $writer,
        private readonly ReverseJournal $reverse,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * The opening journal in force (not reversed) for the branch (null = organization-wide).
     */
    public static function current(string $organizationId, ?string $branchId): ?Journal
    {
        return Journal::query()->where('journals.organization_id', $organizationId)->where('journals.kind', 'opening')
            ->when($branchId === null, fn ($q) => $q->whereNull('journals.branch_id'), fn ($q) => $q->where('journals.branch_id', $branchId))
            ->whereNotExists(fn ($q) => $q->from('journals as r')->whereColumn('r.reverses_journal_id', 'journals.id'))
            ->orderByDesc('journals.created_at')->orderByDesc('journals.number')->first();
    }

    /**
     * @param  array{date: string, branch_id?: ?string, memo?: ?string, lines: list<array<string, mixed>>}  $data
     * @return Journal|null the new opening journal (null when every amount is zero: the old one is only reversed)
     *
     * @throws BusinessRuleViolation ACCOUNT_INACTIVE
     */
    public function __invoke(TenantUser $actor, string $organizationId, array $data): ?Journal
    {
        $this->settings->get($organizationId);
        $branchId = $data['branch_id'] ?? null;
        $lines = $this->manualLines->resolve($organizationId, $data['lines'], $branchId, skipZero: true);
        $equityId = $this->chart->idsByKey($organizationId, [SystemAccount::OPENING_EQUITY])[SystemAccount::OPENING_EQUITY];

        $difference = '0.00';
        foreach ($lines as $line) {
            $difference = Decimal::add($difference, Decimal::sub($line['debit'], $line['credit'], 2), 2);
        }
        if (! Decimal::isZero($difference)) {
            $lines[] = [
                'account_id' => $equityId,
                'debit' => Decimal::isNegative($difference) ? Decimal::negate($difference, 2) : '0.00',
                'credit' => Decimal::isNegative($difference) ? '0.00' : $difference,
                'branch_id' => $branchId,
                'description' => 'Opening balance equity',
                'party_type' => null,
                'party_id' => null,
            ];
        }

        return DB::transaction(function () use ($actor, $organizationId, $data, $branchId, $lines) {
            // Serializes concurrent "set opening balances" of the organization.
            DB::select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ["accounting:opening:{$organizationId}"]);

            $previous = self::current($organizationId, $branchId);
            if ($previous !== null) {
                ($this->reverse)($actor, $previous, $data['date'], "Replaces opening balances {$previous->number}", allowOpening: true);
            }

            $journal = null;
            if ($lines !== []) {
                $journal = $this->writer->write($organizationId, [
                    'branch_id' => $branchId,
                    'date' => $data['date'],
                    'memo' => trim((string) ($data['memo'] ?? '')) !== '' ? trim((string) $data['memo']) : 'Opening balances',
                    'kind' => 'opening',
                    'created_by' => (string) $actor->getAuthIdentifier(),
                ], $lines);
            }

            $this->audit->record('accounting.opening_balances_set', $journal, new: [
                'number' => $journal?->number, 'replaced' => $previous?->number, 'date' => $data['date'], 'lines' => count($lines),
            ]);

            return $journal;
        });
    }
}
