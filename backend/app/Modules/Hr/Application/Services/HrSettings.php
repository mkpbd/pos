<?php

namespace App\Modules\Hr\Application\Services;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * HR settings, one row per organization, created on first use together with the default leave
 * types (Bangladesh Labour Act 2006; all editable) — so the defaults are seeded exactly once and a
 * deleted type does not come back. A branch may override the weekly off days.
 */
class HrSettings
{
    /** name, code, paid, days_per_year, accrual, carry_forward_max */
    private const DEFAULT_LEAVE_TYPES = [
        ['Casual leave', 'CL', true, '10', 'fixed', null],
        ['Sick leave', 'SL', true, '14', 'fixed', null],
        ['Earned leave', 'EL', true, null, 'earned', '60'],
        ['Maternity leave', 'ML', true, '112', 'fixed', null],
        ['Unpaid leave', 'UL', false, null, 'fixed', null],
    ];

    /** HR2: the payroll settings (read with payroll.view, changed with payroll.manage). */
    public const PAYROLL_KEYS = [
        'absence_basis', 'half_day_counts', 'late_days_per_absence', 'unmarked_as', 'overtime_multiplier', 'overtime_hours_basis',
        'pf_employee_percent', 'pf_employer_percent', 'round_net_to', 'festival_bonus_percent', 'festival_bonus_min_service_months', 'festival_bonus_prorate',
        'payroll_second_approver',
    ];

    public function __construct(private readonly AuditTrail $audit) {}

    /**
     * @return array{weekly_off_days: list<int>, work_starts_at: string, work_hours_per_day: string, late_after_minutes: int, half_day_after_minutes: int, earned_leave_days_per: int, absence_basis: string, half_day_counts: string, late_days_per_absence: int, unmarked_as: string, overtime_multiplier: string, overtime_hours_basis: int, pf_employee_percent: string, pf_employer_percent: string, round_net_to: string, festival_bonus_percent: string, festival_bonus_min_service_months: int, festival_bonus_prorate: bool, payroll_second_approver: bool}
     */
    public function get(string $organizationId): array
    {
        $row = DB::table('hr_settings')->where('organization_id', $organizationId)->first();
        if ($row === null) {
            DB::transaction(function () use ($organizationId) {
                $inserted = DB::table('hr_settings')->insertOrIgnore(['organization_id' => $organizationId, 'created_at' => now(), 'updated_at' => now()]);
                if ($inserted === 1) {
                    $this->seedLeaveTypes($organizationId);
                }
            });
            $row = DB::table('hr_settings')->where('organization_id', $organizationId)->first();
        }

        return [
            'weekly_off_days' => self::days($row->weekly_off_days) ?? [5],
            'work_starts_at' => substr((string) $row->work_starts_at, 0, 5),
            'work_hours_per_day' => Decimal::round((string) $row->work_hours_per_day, 2),
            'late_after_minutes' => (int) $row->late_after_minutes,
            'half_day_after_minutes' => (int) $row->half_day_after_minutes,
            'earned_leave_days_per' => (int) $row->earned_leave_days_per,
            // HR2 payroll.
            'absence_basis' => (string) $row->absence_basis,
            'half_day_counts' => Decimal::round((string) $row->half_day_counts, 2),
            'late_days_per_absence' => (int) $row->late_days_per_absence,
            'unmarked_as' => (string) $row->unmarked_as,
            'overtime_multiplier' => Decimal::round((string) $row->overtime_multiplier, 2),
            'overtime_hours_basis' => (int) $row->overtime_hours_basis,
            'pf_employee_percent' => Decimal::round((string) $row->pf_employee_percent, 2),
            'pf_employer_percent' => Decimal::round((string) $row->pf_employer_percent, 2),
            'round_net_to' => Decimal::compare((string) $row->round_net_to, '1') === 0 ? '1' : '0.01',
            'festival_bonus_percent' => Decimal::round((string) $row->festival_bonus_percent, 2),
            'festival_bonus_min_service_months' => (int) $row->festival_bonus_min_service_months,
            'festival_bonus_prorate' => (bool) $row->festival_bonus_prorate,
            'payroll_second_approver' => (bool) $row->payroll_second_approver,
        ];
    }

    /**
     * @param  array<string, mixed>  $changes  any of the get() keys
     * @return array<string, mixed>
     */
    public function update(string $organizationId, array $changes): array
    {
        $before = $this->get($organizationId);

        return DB::transaction(function () use ($organizationId, $changes, $before) {
            $values = array_intersect_key($changes, $before);
            if (isset($values['weekly_off_days'])) {
                $values['weekly_off_days'] = json_encode(self::normalizeDays($values['weekly_off_days']));
            }
            DB::table('hr_settings')->where('organization_id', $organizationId)->update($values + ['updated_at' => now()]);
            $after = $this->get($organizationId);
            [$old, $new] = Changes::between($before, $after);
            if ($new !== []) {
                $this->audit->record('hr_settings.updated', null, $old, $new);
            }

            return $after;
        });
    }

    /**
     * Branch overrides of the weekly off days, keyed by branch id.
     *
     * @return array<string, list<int>>
     */
    public function branchOverrides(string $organizationId): array
    {
        return DB::table('hr_branch_settings')->where('organization_id', $organizationId)->whereNotNull('weekly_off_days')
            ->pluck('weekly_off_days', 'branch_id')->map(fn ($days) => self::days($days) ?? [])->all();
    }

    /**
     * @param  list<int>|null  $days  NULL = follow the organization
     */
    public function overrideBranch(string $organizationId, string $branchId, ?array $days): void
    {
        $before = $this->branchOverrides($organizationId)[$branchId] ?? null;
        $after = $days === null ? null : self::normalizeDays($days);
        DB::transaction(function () use ($organizationId, $branchId, $before, $after) {
            DB::table('hr_branch_settings')->upsert([[
                'branch_id' => $branchId,
                'organization_id' => $organizationId,
                'weekly_off_days' => $after === null ? null : json_encode($after),
                'created_at' => now(),
                'updated_at' => now(),
            ]], ['branch_id'], ['weekly_off_days', 'updated_at']);
            if ($before !== $after) {
                $this->audit->record('hr_settings.branch_updated', null, ['weekly_off_days' => $before], ['weekly_off_days' => $after], ['branch_id' => $branchId]);
            }
        });
    }

    /**
     * The weekly off days (ISO weekday numbers) of a branch.
     *
     * @return list<int>
     */
    public function weeklyOffDays(string $organizationId, string $branchId): array
    {
        return $this->branchOverrides($organizationId)[$branchId] ?? $this->get($organizationId)['weekly_off_days'];
    }

    /**
     * @param  array<int, mixed>  $days
     * @return list<int>
     */
    private static function normalizeDays(array $days): array
    {
        $days = array_values(array_unique(array_map('intval', $days)));
        sort($days);

        return $days;
    }

    /**
     * @return list<int>|null
     */
    private static function days(mixed $json): ?array
    {
        $days = is_string($json) ? json_decode($json, true) : $json;

        return is_array($days) ? self::normalizeDays($days) : null;
    }

    private function seedLeaveTypes(string $organizationId): void
    {
        foreach (self::DEFAULT_LEAVE_TYPES as [$name, $code, $paid, $days, $accrual, $carry]) {
            DB::table('leave_types')->insert([
                'id' => (string) Str::uuid(),
                'organization_id' => $organizationId,
                'name' => $name,
                'code' => $code,
                'paid' => $paid,
                'days_per_year' => $days,
                'accrual' => $accrual,
                'carry_forward_max' => $carry,
                'requires_document' => false,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }
}
