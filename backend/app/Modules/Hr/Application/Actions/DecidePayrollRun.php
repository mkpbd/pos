<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Hr\Application\Services\AdvanceBook;
use App\Modules\Hr\Application\Services\HrSettings;
use App\Modules\Hr\Infrastructure\Models\PayrollRun;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\DB;

/**
 * HR2 §3: approving a draft run (it locks the run, records the advance recoveries and posts the
 * run to the books after commit) and cancelling a run — a draft freely, an approved unpaid run with
 * a reversing journal and its advance recoveries given back; never once anything is paid.
 * With the payroll_second_approver setting on, the person who prepared a run cannot approve it
 * (SELF_APPROVAL); off (the default) a single owner prepares and approves.
 */
class DecidePayrollRun
{
    public function __construct(
        private readonly AdvanceBook $advances,
        private readonly AuditTrail $audit,
        private readonly JournalPoster $journals,
        private readonly HrSettings $settings,
    ) {}

    /**
     * @throws BusinessRuleViolation PAYROLL_NOT_DRAFT, SELF_APPROVAL, PAYROLL_BLOCKING_WARNINGS, ADVANCE_CHANGED
     */
    public function approve(TenantUser $actor, PayrollRun $run): PayrollRun
    {
        return DB::transaction(function () use ($actor, $run) {
            $run = PayrollRun::query()->whereKey($run->id)->lockForUpdate()->firstOrFail();
            if ($run->status !== 'draft') {
                throw new BusinessRuleViolation('PAYROLL_NOT_DRAFT', 'Only a draft payroll run can be approved.');
            }
            if ($this->settings->get($run->organization_id)['payroll_second_approver']
                && $run->prepared_by !== null && $run->prepared_by === (string) $actor->getAuthIdentifier()) {
                throw new BusinessRuleViolation('SELF_APPROVAL', 'You cannot approve a payroll run you prepared yourself.');
            }
            $blocked = $run->lines()->get()->filter(fn ($line) => collect($line->warnings)->contains(fn ($w) => ($w['blocking'] ?? false) === true));
            if ($blocked->isNotEmpty()) {
                throw new BusinessRuleViolation('PAYROLL_BLOCKING_WARNINGS', 'Resolve the blocking warnings of this run first.', ['line_ids' => $blocked->pluck('id')->values()->all()]);
            }

            $this->advances->recover($run);
            $run->fill([
                'status' => Decimal::isZero((string) $run->total_net) ? 'paid' : 'approved',
                'approved_by' => (string) $actor->getAuthIdentifier(),
                'approved_at' => now(),
            ])->save();
            $this->audit->record('payroll.run_approved', $run, ['status' => 'draft'], [
                'status' => $run->status,
                'number' => $run->number,
                'total_gross' => (string) $run->total_gross,
                'total_deductions' => (string) $run->total_deductions,
                'total_net' => (string) $run->total_net,
            ]);
            $this->journals->queue('payroll_run', $run->id);

            return $run;
        });
    }

    /**
     * A draft needs payroll.manage (the route), an approved run payroll.approve too ($mayApprove).
     *
     * @throws BusinessRuleViolation PAYROLL_NOT_CANCELLABLE, PAYROLL_PAID
     */
    public function cancel(TenantUser $actor, PayrollRun $run, ?string $reason, bool $mayApprove): PayrollRun
    {
        return DB::transaction(function () use ($actor, $run, $reason, $mayApprove) {
            $run = PayrollRun::query()->whereKey($run->id)->lockForUpdate()->firstOrFail();
            if ($run->status === 'cancelled') {
                throw new BusinessRuleViolation('PAYROLL_NOT_CANCELLABLE', 'This payroll run is already cancelled.');
            }
            if ($run->status === 'paid' || Decimal::compare((string) $run->total_paid, '0') > 0) {
                throw new BusinessRuleViolation('PAYROLL_PAID', 'Salary has been paid on this run; it can no longer be cancelled.');
            }
            $approved = $run->status === 'approved';
            if ($approved && ! $mayApprove) {
                throw new AuthorizationException('This action is unauthorized.');
            }
            if ($approved) {
                $this->advances->restore($run);
            }
            $before = $run->status;
            $run->fill(['status' => 'cancelled', 'cancelled_by' => (string) $actor->getAuthIdentifier(), 'cancelled_at' => now()])->save();
            $this->audit->record('payroll.run_cancelled', $run, ['status' => $before], ['status' => 'cancelled'], ['number' => $run->number, 'reason' => $reason]);
            if ($approved) {
                $this->journals->queue('payroll_run_cancellation', $run->id);
            }

            return $run;
        });
    }
}
