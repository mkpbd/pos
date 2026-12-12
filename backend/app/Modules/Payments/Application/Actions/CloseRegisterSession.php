<?php

namespace App\Modules\Payments\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Payments\Application\Services\DrawerCash;
use App\Modules\Payments\Domain\SessionStatus;
use App\Modules\Payments\Infrastructure\Models\CashRegister;
use App\Modules\Payments\Infrastructure\Models\RegisterSession;
use App\Modules\Pos\Application\Contracts\TillApprovals;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Critical workflow #11: cash register closing. Compares the counted cash with what the
 * ledger says should be in the drawer and freezes the session with the variance.
 * The cashier closes their own session; `cash_registers.manage` can close anyone's.
 *
 * REG1: the count may come as notes and coins (`denominations`: the server adds them up and
 * they must equal `counted_cash`). When the register has a variance limit and the variance
 * passes it, a cashier needs a manager's `register_close` approval (PIN at the till, bound to
 * this session and given at a store of its branch); someone with `cash_registers.manage` needs
 * none.
 */
class CloseRegisterSession
{
    public function __construct(
        private readonly DrawerCash $drawer,
        private readonly AuditTrail $audit,
        private readonly JournalPoster $journals,
        private readonly TillApprovals $approvals,
    ) {}

    /**
     * @param  array{counted_cash: string, notes?: ?string, denominations?: ?list<array{value: string, count: int}>, approval_id?: ?string}  $data
     */
    public function __invoke(TenantUser $actor, RegisterSession $session, array $data): RegisterSession
    {
        $own = $session->opened_by === $actor->getAuthIdentifier();
        $manages = Gate::forUser($actor)->allows('cash_registers.manage');
        if (! $actor->canAccessBranch($session->branch_id) || (! $own && ! $manages)) {
            throw new NotFoundHttpException;
        }
        $counted = Money::of($data['counted_cash'], $session->currency);
        $denominations = $this->denominations($data['denominations'] ?? null, $counted);
        $notes = filled($data['notes'] ?? null) ? trim((string) $data['notes']) : null;

        return DB::transaction(function () use ($actor, $session, $counted, $denominations, $notes, $data, $manages) {
            /** @var RegisterSession $locked */
            $locked = RegisterSession::query()->whereKey($session->id)->lockForUpdate()->firstOrFail();
            if ($locked->status !== SessionStatus::Open) {
                throw new BusinessRuleViolation('SESSION_CLOSED', "Session {$locked->number} is already closed.");
            }

            $expected = $this->drawer->expected($locked);
            $variance = Decimal::sub($counted->amount(), $expected, 2);
            $approval = $manages ? null : $this->varianceApproval($actor, $locked, $variance, $data['approval_id'] ?? null);

            $locked->update([
                'status' => SessionStatus::Closed,
                'expected_cash' => $expected,
                'counted_cash' => $counted->amount(),
                'counted_denominations' => $denominations,
                'variance' => $variance,
                'variance_approved_by' => $approval['approver_id'] ?? null,
                'closing_notes' => $notes,
                'closed_by' => $actor->getAuthIdentifier(),
                'closed_at' => now(),
            ]);
            if ($approval !== null) {
                $this->approvals->consume($approval['id'], $locked->id);
            }

            $this->audit->record('register_session.closed', $locked, old: ['status' => SessionStatus::Open->value], new: [
                'status' => SessionStatus::Closed->value,
                'expected_cash' => $locked->expected_cash,
                'counted_cash' => $locked->counted_cash,
                'variance' => $locked->variance,
                'variance_approved_by' => $locked->variance_approved_by,
            ]);
            // ACC1b: the variance as cash over / short (nothing to post when it is 0).
            $this->journals->queue('register_close', $locked->id);

            return $locked;
        });
    }

    /**
     * The note / coin count, normalized; it must add up to the counted cash (the server never
     * trusts a client total).
     *
     * @param  ?list<array{value: string, count: int}>  $rows
     * @return ?list<array{value: string, count: int}>
     */
    private function denominations(?array $rows, Money $counted): ?array
    {
        if ($rows === null) {
            return null;
        }
        $kept = [];
        $sum = Money::zero($counted->currency);
        foreach ($rows as $row) {
            $count = (int) $row['count'];
            if ($count === 0) {
                continue;
            }
            $value = Money::of((string) $row['value'], $counted->currency);
            $sum = $sum->plus($value->times($count));
            $kept[] = ['value' => $value->amount(), 'count' => $count];
        }
        if (! $sum->equals($counted)) {
            throw ValidationException::withMessages(['counted_cash' => ["The notes and coins add up to {$sum->amount()}, not {$counted->amount()}."]]);
        }

        return $kept;
    }

    /**
     * REG1: the manager's approval a variance beyond the register's limit needs, or null when
     * none is needed.
     *
     * @return ?array{id: string, approver_id: string, approver_name: string}
     *
     * @throws BusinessRuleViolation VARIANCE_APPROVAL_REQUIRED, APPROVAL_INVALID
     */
    private function varianceApproval(TenantUser $actor, RegisterSession $session, string $variance, ?string $approvalId): ?array
    {
        $limit = CashRegister::query()->whereKey($session->cash_register_id)->value('variance_limit');
        if ($limit === null) {
            return null;
        }
        $absolute = Decimal::isNegative($variance) ? Decimal::negate($variance, 2) : $variance;
        if (Decimal::compare($absolute, (string) $limit) <= 0) {
            return null;
        }
        if ($approvalId === null) {
            throw new BusinessRuleViolation(
                'VARIANCE_APPROVAL_REQUIRED',
                "The drawer is {$variance} off, more than the register allows ({$limit}); a manager must approve the close.",
                ['variance' => $variance, 'limit' => Decimal::round((string) $limit, 2)],
            );
        }

        // Bound to this session and given at a store of its branch (AC0), for this cashier.
        return $this->approvals->check($approvalId, (string) $actor->getAuthIdentifier(), TillApprovals::REGISTER_CLOSE, [
            'session_id' => $session->id,
            'branch_id' => $session->branch_id,
        ]);
    }
}
