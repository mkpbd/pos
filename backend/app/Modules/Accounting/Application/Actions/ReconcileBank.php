<?php

namespace App\Modules\Accounting\Application\Actions;

use App\Modules\Accounting\Application\Queries\ReconciliationQueries;
use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Infrastructure\Models\BankReconciliation;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * ACC2: bank reconciliation writes — open a draft (one per account), change its statement, tick
 * lines, finish it (only with no difference; its lines are then reconciled for good), delete a
 * draft, undo the latest finished one. Each runs in a transaction on the locked reconciliation
 * row and is audited.
 */
class ReconcileBank
{
    public function __construct(
        private readonly AccountingSettings $settings,
        private readonly ReconciliationQueries $queries,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{account_id: string, statement_date: string, statement_balance: string|int|float}  $data
     *
     * @throws BusinessRuleViolation RECONCILIATION_OPEN (409)
     */
    public function open(TenantUser $actor, string $organizationId, array $data): BankReconciliation
    {
        $this->settings->get($organizationId);
        $isMoney = DB::table('accounts')->where('organization_id', $organizationId)->where('id', $data['account_id'])->value('is_money');
        if (! $isMoney) {
            throw ValidationException::withMessages(['account_id' => ['Choose a money account.']]);
        }

        try {
            return DB::transaction(function () use ($actor, $organizationId, $data) {
                if (BankReconciliation::query()->where('account_id', $data['account_id'])->where('status', BankReconciliation::DRAFT)->exists()) {
                    throw self::alreadyOpen();
                }
                $reconciliation = BankReconciliation::query()->create([
                    'organization_id' => $organizationId,
                    'account_id' => $data['account_id'],
                    'statement_date' => $data['statement_date'],
                    'statement_balance' => Decimal::round((string) $data['statement_balance'], 2),
                    'status' => BankReconciliation::DRAFT,
                    'created_by' => (string) $actor->getAuthIdentifier(),
                ]);
                $this->audit->record('accounting.reconciliation_opened', $reconciliation, new: $this->audited($reconciliation));

                return $reconciliation;
            });
        } catch (UniqueConstraintViolationException) {
            throw self::alreadyOpen(); // a concurrent open won the one-draft index
        }
    }

    /**
     * Changes a draft's statement; ticked lines dated after a new statement date are unticked.
     *
     * @param  array{statement_date?: string, statement_balance?: string|int|float}  $data
     */
    public function update(BankReconciliation $reconciliation, array $data): BankReconciliation
    {
        return DB::transaction(function () use ($reconciliation, $data) {
            $r = $this->lockDraft($reconciliation);
            $old = $this->audited($r);
            if (isset($data['statement_date'])) {
                $r->statement_date = $data['statement_date'];
            }
            if (isset($data['statement_balance'])) {
                $r->statement_balance = Decimal::round((string) $data['statement_balance'], 2);
            }
            $r->save();

            DB::table('bank_reconciliation_lines')->where('bank_reconciliation_id', $r->id)
                ->whereIn('journal_line_id', fn ($q) => $q->select('l.id')->from('journal_lines as l')
                    ->join('journals as j', 'j.id', '=', 'l.journal_id')->where('j.date', '>', $r->statement_date->toDateString()))
                ->delete();

            $this->audit->record('accounting.reconciliation_updated', $r, old: $old, new: $this->audited($r));

            return $r;
        });
    }

    /**
     * Replaces a draft's ticked lines: lines of its account dated up to the statement date that
     * no other reconciliation holds.
     *
     * @param  list<string>  $lineIds
     */
    public function tick(BankReconciliation $reconciliation, array $lineIds): BankReconciliation
    {
        $lineIds = array_values(array_unique($lineIds));

        return DB::transaction(function () use ($reconciliation, $lineIds) {
            $r = $this->lockDraft($reconciliation);
            $valid = $lineIds === [] ? 0 : DB::table('journal_lines as l')
                ->join('journals as j', 'j.id', '=', 'l.journal_id')
                ->leftJoin('bank_reconciliation_lines as rl', 'rl.journal_line_id', '=', 'l.id')
                ->where('l.organization_id', $r->organization_id)->where('l.account_id', $r->account_id)
                ->where('j.date', '<=', $r->statement_date->toDateString())
                ->where(fn ($q) => $q->whereNull('rl.id')->orWhere('rl.bank_reconciliation_id', $r->id))
                ->whereIn('l.id', $lineIds)->count();
            if ($valid !== count($lineIds)) {
                throw ValidationException::withMessages(['journal_line_ids' => ['Some lines are not open lines of this account up to the statement date.']]);
            }

            DB::table('bank_reconciliation_lines')->where('bank_reconciliation_id', $r->id)->delete();
            DB::table('bank_reconciliation_lines')->insert(array_map(fn (string $id) => [
                'id' => (string) Str::uuid7(), 'bank_reconciliation_id' => $r->id, 'journal_line_id' => $id,
            ], $lineIds));
            $r->touch();

            $this->audit->record('accounting.reconciliation_lines_saved', $r, new: ['lines' => count($lineIds)]);

            return $r;
        });
    }

    /**
     * @throws BusinessRuleViolation RECONCILIATION_NOT_BALANCED, RECONCILIATION_FINISHED
     */
    public function finish(TenantUser $actor, BankReconciliation $reconciliation): BankReconciliation
    {
        return DB::transaction(function () use ($actor, $reconciliation) {
            $r = $this->lockDraft($reconciliation);
            $difference = $this->queries->difference($r);
            if (! Decimal::isZero($difference)) {
                throw new BusinessRuleViolation('RECONCILIATION_NOT_BALANCED',
                    "The cleared balance differs from the statement balance by {$difference}.", ['difference' => $difference]);
            }

            DB::table('bank_reconciliations')->where('id', $r->id)->update([
                'status' => BankReconciliation::FINISHED,
                'finished_by' => (string) $actor->getAuthIdentifier(),
                'finished_at' => DB::raw('clock_timestamp()'),
                'updated_at' => now(),
            ]);
            $r->refresh();
            $this->audit->record('accounting.reconciliation_finished', $r, new: $this->audited($r));

            return $r;
        });
    }

    /**
     * @throws BusinessRuleViolation RECONCILIATION_FINISHED
     */
    public function delete(BankReconciliation $reconciliation): void
    {
        DB::transaction(function () use ($reconciliation) {
            $r = $this->lockDraft($reconciliation);
            $this->audit->record('accounting.reconciliation_deleted', $r, old: $this->audited($r));
            DB::table('bank_reconciliation_lines')->where('bank_reconciliation_id', $r->id)->delete();
            $r->delete();
        });
    }

    /**
     * Back to draft — only the account's latest finished reconciliation, and only while the
     * account has no other draft.
     *
     * @throws BusinessRuleViolation RECONCILIATION_NOT_FINISHED, RECONCILIATION_NOT_LATEST, RECONCILIATION_OPEN (409)
     */
    public function undo(BankReconciliation $reconciliation): BankReconciliation
    {
        return DB::transaction(function () use ($reconciliation) {
            $r = BankReconciliation::query()->whereKey($reconciliation->id)->lockForUpdate()->firstOrFail();
            if ($r->status !== BankReconciliation::FINISHED) {
                throw new BusinessRuleViolation('RECONCILIATION_NOT_FINISHED', 'Only a finished reconciliation can be undone.');
            }
            if (! $this->queries->isLatestFinished($r)) {
                throw new BusinessRuleViolation('RECONCILIATION_NOT_LATEST', 'Only the latest finished reconciliation of the account can be undone.');
            }
            if (BankReconciliation::query()->where('account_id', $r->account_id)->where('status', BankReconciliation::DRAFT)->exists()) {
                throw self::alreadyOpen();
            }

            $old = $this->audited($r);
            $r->fill(['status' => BankReconciliation::DRAFT, 'finished_by' => null, 'finished_at' => null])->save();
            $this->audit->record('accounting.reconciliation_undone', $r, old: $old, new: $this->audited($r));

            return $r;
        });
    }

    private function lockDraft(BankReconciliation $reconciliation): BankReconciliation
    {
        $r = BankReconciliation::query()->whereKey($reconciliation->id)->lockForUpdate()->firstOrFail();
        if ($r->status !== BankReconciliation::DRAFT) {
            throw new BusinessRuleViolation('RECONCILIATION_FINISHED', 'This reconciliation is finished; undo it to change it.');
        }

        return $r;
    }

    /** @return array<string, mixed> */
    private function audited(BankReconciliation $r): array
    {
        return [
            'account_id' => $r->account_id,
            'statement_date' => $r->statement_date->toDateString(),
            'statement_balance' => Decimal::round((string) $r->statement_balance, 2),
            'status' => $r->status,
        ];
    }

    private static function alreadyOpen(): BusinessRuleViolation
    {
        return new BusinessRuleViolation('RECONCILIATION_OPEN', 'This account already has a reconciliation in progress.', status: 409);
    }
}
