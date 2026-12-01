<?php

namespace App\Modules\Hr\Application\Services;

use App\Modules\Hr\Infrastructure\Models\EmployeeAdvance;
use App\Modules\Hr\Infrastructure\Models\PayrollLine;
use App\Modules\Hr\Infrastructure\Models\PayrollRun;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * HR2 §5: what salary runs recover from employees' open advances / loans. The installment due in
 * a period = min(installment, remaining) of every open advance whose start period has come. An
 * approved run records its recoveries (oldest advance first); cancelling the run gives them back.
 */
class AdvanceBook
{
    /**
     * Due installments per employee for $period (YYYY-MM).
     *
     * @param  list<string>  $employeeIds
     * @return array<string, string>
     */
    public function due(array $employeeIds, string $period): array
    {
        $due = [];
        foreach ($this->open($employeeIds)->where('start_period', '<=', $period)->get() as $advance) {
            $installment = Decimal::min((string) $advance->installment_amount, Decimal::sub((string) $advance->amount, (string) $advance->recovered_amount, 2));
            $due[$advance->employee_id] = Decimal::add($due[$advance->employee_id] ?? '0', $installment, 2);
        }

        return $due;
    }

    /** What the employee still owes on open advances (the most a run may recover). */
    public function remaining(string $employeeId): string
    {
        return Decimal::round((string) $this->open([$employeeId])->sum(DB::raw('amount - recovered_amount')), 2);
    }

    /**
     * Records an approved run's recoveries (the advances row-locked; oldest first).
     *
     * @throws BusinessRuleViolation ADVANCE_CHANGED when an employee now owes less than the line recovers
     */
    public function recover(PayrollRun $run): void
    {
        $lines = $run->lines()->where('advance_recovery', '>', 0)->orderBy('employee_id')->get();
        foreach ($lines as $line) {
            /** @var PayrollLine $line */
            $left = (string) $line->advance_recovery;
            $advances = $this->open([$line->employee_id])->orderBy('start_period')->orderBy('given_on')->orderBy('number')->lockForUpdate()->get();
            foreach ($advances as $advance) {
                if (Decimal::isZero($left)) {
                    break;
                }
                $take = Decimal::min($left, Decimal::sub((string) $advance->amount, (string) $advance->recovered_amount, 2));
                if (! Decimal::isZero($take)) {
                    $this->apply($advance, $take);
                    DB::table('advance_recoveries')->insert([
                        'id' => (string) Str::uuid7(),
                        'organization_id' => $run->organization_id,
                        'employee_advance_id' => $advance->id,
                        'payroll_run_id' => $run->id,
                        'payroll_line_id' => $line->id,
                        'amount' => $take,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                    $left = Decimal::sub($left, $take, 2);
                }
            }
            if (! Decimal::isZero($left)) {
                throw new BusinessRuleViolation('ADVANCE_CHANGED', "{$line->employee_name} owes less on advances than this run recovers. Recalculate the run first.", ['line_id' => $line->id]);
            }
        }
    }

    /** Gives a cancelled run's recoveries back to the advances. */
    public function restore(PayrollRun $run): void
    {
        $recoveries = DB::table('advance_recoveries')->where('payroll_run_id', $run->id)->whereNull('reversed_at')->get();
        foreach ($recoveries as $recovery) {
            $advance = EmployeeAdvance::query()->whereKey($recovery->employee_advance_id)->lockForUpdate()->firstOrFail();
            $this->apply($advance, Decimal::negate((string) $recovery->amount, 2));
        }
        DB::table('advance_recoveries')->where('payroll_run_id', $run->id)->whereNull('reversed_at')->update(['reversed_at' => now(), 'updated_at' => now()]);
    }

    private function apply(EmployeeAdvance $advance, string $amount): void
    {
        $recovered = Decimal::add((string) $advance->recovered_amount, $amount, 2);
        $advance->fill([
            'recovered_amount' => $recovered,
            'status' => Decimal::compare($recovered, (string) $advance->amount) >= 0 ? 'settled' : 'open',
        ])->save();
    }

    /**
     * @param  list<string>  $employeeIds
     * @return Builder<EmployeeAdvance>
     */
    private function open(array $employeeIds)
    {
        return EmployeeAdvance::query()->whereIn('employee_id', $employeeIds)->where('status', 'open');
    }
}
