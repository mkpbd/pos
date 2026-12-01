<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Hr\Infrastructure\Models\PayrollLine;
use App\Modules\Hr\Infrastructure\Models\PayrollPayment;
use App\Modules\Hr\Infrastructure\Models\PayrollRun;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * HR2 §4: pays lines of an approved run — the listed lines (each in full unless an amount is
 * given) or every line still owed (`all`), by each employee's payment method unless overridden.
 * The run and its lines are row-locked, so two payments of the same line cannot both pass; a fully
 * paid line answers ALREADY_PAID. Each payment is posted (payroll_payment) after commit; the run
 * becomes `paid` once every line is fully paid. Not through the till drawer / payments ledger.
 */
class PayPayrollRun
{
    public function __construct(
        private readonly PreparePayrollRun $runs,
        private readonly AuditTrail $audit,
        private readonly JournalPoster $journals,
    ) {}

    /**
     * @param  array{paid_on: string, all?: bool, method?: ?string, reference?: ?string, lines?: list<array{line_id: string, amount?: ?string, method?: ?string, reference?: ?string}>}  $data
     * @return array{0: PayrollRun, 1: list<PayrollPayment>}
     *
     * @throws BusinessRuleViolation PAYROLL_NOT_APPROVED, ALREADY_PAID, PAYMENT_EXCEEDS_NET
     */
    public function __invoke(TenantUser $actor, PayrollRun $run, array $data): array
    {
        return DB::transaction(function () use ($actor, $run, $data) {
            $run = PayrollRun::query()->whereKey($run->id)->lockForUpdate()->firstOrFail();
            if ($run->status === 'paid') {
                throw new BusinessRuleViolation('ALREADY_PAID', 'Every line of this payroll run is paid already.');
            }
            if ($run->status !== 'approved') {
                throw new BusinessRuleViolation('PAYROLL_NOT_APPROVED', 'Only an approved payroll run can be paid.');
            }

            $all = (bool) ($data['all'] ?? false);
            $requested = collect($data['lines'] ?? [])->keyBy('line_id');
            $lines = PayrollLine::query()->where('payroll_run_id', $run->id)
                ->when(! $all, fn ($q) => $q->whereIn('id', $requested->keys()->all()))
                ->orderBy('employee_name')->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            foreach ($requested->keys() as $i => $id) {
                if (! $lines->has($id)) {
                    throw ValidationException::withMessages(["lines.{$i}.line_id" => ['This line is not on the payroll run.']]);
                }
            }

            $payments = [];
            $index = array_flip($requested->keys()->all());
            foreach ($lines as $line) {
                /** @var PayrollLine $line */
                $remaining = Decimal::sub((string) $line->net_pay, (string) $line->paid_amount, 2);
                $item = $requested->get($line->id, []);
                if (Decimal::compare($remaining, '0') <= 0) {
                    if ($all) {
                        continue;
                    }
                    throw new BusinessRuleViolation('ALREADY_PAID', "{$line->employee_name} is paid in full already.", ['line_id' => $line->id]);
                }
                $amount = filled($item['amount'] ?? null) ? Decimal::round((string) $item['amount'], 2) : $remaining;
                if (Decimal::compare($amount, $remaining) > 0) {
                    throw new BusinessRuleViolation('PAYMENT_EXCEEDS_NET', "More than the {$remaining} still owed to {$line->employee_name}.", ['line_id' => $line->id, 'remaining' => $remaining, 'field' => 'lines.'.($index[$line->id] ?? 0).'.amount']);
                }
                if (Decimal::compare($amount, '0') <= 0) {
                    throw ValidationException::withMessages(['lines.'.($index[$line->id] ?? 0).'.amount' => ['The amount must be greater than zero.']]);
                }
                $reference = $item['reference'] ?? $data['reference'] ?? null;
                $payment = PayrollPayment::query()->create([
                    'organization_id' => $run->organization_id,
                    'payroll_run_id' => $run->id,
                    'payroll_line_id' => $line->id,
                    'employee_id' => $line->employee_id,
                    'amount' => $amount,
                    'method' => $item['method'] ?? $data['method'] ?? $line->payment_method,
                    'paid_on' => $data['paid_on'],
                    'reference' => filled($reference) ? trim((string) $reference) : null,
                    'created_by' => (string) $actor->getAuthIdentifier(),
                ]);
                $line->forceFill(['paid_amount' => Decimal::add((string) $line->paid_amount, $amount, 2)])->save();
                $this->journals->queue('payroll_payment', $payment->id);
                $payments[] = $payment;
            }
            if ($payments === []) {
                throw new BusinessRuleViolation('ALREADY_PAID', 'Every line of this payroll run is paid already.');
            }

            $this->runs->refreshTotals($run);
            $owed = PayrollLine::query()->where('payroll_run_id', $run->id)->whereColumn('paid_amount', '<', 'net_pay')->exists();
            if (! $owed) {
                $run->fill(['status' => 'paid'])->save();
            }
            $total = array_reduce($payments, fn (string $sum, PayrollPayment $p) => Decimal::add($sum, (string) $p->amount, 2), '0.00');
            $this->audit->record('payroll.paid', $run, new: [
                'number' => $run->number,
                'payments' => count($payments),
                'amount' => $total,
                'paid_on' => $data['paid_on'],
                'methods' => collect($payments)->countBy('method')->all(),
                'status' => $run->status,
            ]);

            return [$run, $payments];
        });
    }
}
