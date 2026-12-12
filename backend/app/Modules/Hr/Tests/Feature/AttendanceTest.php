<?php

namespace App\Modules\Hr\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Hr\Application\Queries\AttendanceSummary;
use App\Modules\Hr\Tests\Concerns\InteractsWithHr;
use App\Modules\Pos\Tests\Concerns\InteractsWithTills;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * HR1 §3: the daily sheet (defaults from weekly off days, branch override, holidays, approved
 * leave; save, correct, no future dates, audit), clock in / out with the till PIN, the month
 * summary and month sheet. November 2026: the 1st is a Sunday, Fridays are 6, 13, 20, 27.
 */
class AttendanceTest extends TestCase
{
    use InteractsWithHr, InteractsWithTenancy, InteractsWithTills, RefreshDatabase;

    private function at(string $localTime): void
    {
        $this->travelTo(CarbonImmutable::parse($localTime, 'Asia/Dhaka'));
    }

    public function test_the_daily_sheet_shows_defaults_and_saves_audited_corrections(): void
    {
        $this->at('2026-11-16 18:00');
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $second = $this->createBranch($org, 'B2');
        $this->actingAsUser($admin);
        $karim = $this->hireEmployee($branch->id);
        $rina = $this->hireEmployee($branch->id, ['name' => 'Rina', 'phone' => '01711111111']);
        $other = $this->hireEmployee($second->id, ['name' => 'Other', 'phone' => '01722222222']);

        $this->postJson('/api/v1/hr/holidays/bulk', ['holidays' => [
            ['date' => '2026-11-17', 'name' => 'Founders day'],
            ['date' => '2026-12-16', 'name' => 'Victory Day'],
            ['date' => '2026-11-17', 'name' => 'Twice'],
        ]])->assertCreated()->assertJsonPath('data.skipped', 1);
        $this->putJson("/api/v1/hr/settings/branches/{$second->id}", ['weekly_off_days' => [6]])->assertOk();

        $sheet = fn (string $branchId, string $date) => $this->getJson("/api/v1/hr/attendance?branch_id={$branchId}&date={$date}")->assertOk();
        $sheet($branch->id, '2026-11-13')->assertJsonPath('data.day', 'weekly_off')->assertJsonPath('data.rows.0.status', 'weekly_off')->assertJsonPath('data.rows.0.marked', false);
        $sheet($second->id, '2026-11-13')->assertJsonPath('data.day', null)->assertJsonPath('data.rows.0.status', null)->assertJsonCount(1, 'data.rows');
        $sheet($second->id, '2026-11-14')->assertJsonPath('data.day', 'weekly_off');
        $sheet($branch->id, '2026-11-17')->assertJsonPath('data.day', 'holiday')->assertJsonPath('data.holiday', 'Founders day')->assertJsonPath('data.rows.1.status', 'holiday');

        $leave = $this->postJson('/api/v1/hr/leave-requests', ['employee_id' => $rina['id'], 'leave_type_id' => $this->leaveType('CL'), 'starts_on' => '2026-11-16', 'ends_on' => '2026-11-16'])->assertCreated()->json('data');
        $sheet($branch->id, '2026-11-16')->assertJsonPath('data.rows.1.status', null);
        $this->postJson("/api/v1/hr/leave-requests/{$leave['id']}/approve")->assertOk();
        $sheet($branch->id, '2026-11-16')->assertJsonPath('data.rows.1.employee.name', 'Rina')->assertJsonPath('data.rows.1.status', 'leave')->assertJsonPath('data.rows.1.leave_request_id', $leave['id']);

        $save = fn (string $date, array $rows) => $this->putJson('/api/v1/hr/attendance', ['branch_id' => $branch->id, 'date' => $date, 'rows' => $rows]);
        $save('2026-11-16', [['employee_id' => $karim['id'], 'status' => 'present', 'clock_in_at' => '2026-11-16T09:00:00+06:00', 'clock_out_at' => '2026-11-16T17:30:00+06:00']])
            ->assertOk()->assertJsonPath('meta.changed', 1)->assertJsonPath('data.rows.0.status', 'present')->assertJsonPath('data.rows.0.worked_minutes', 510)->assertJsonPath('data.rows.0.source', 'sheet');
        $save('2026-11-16', [['employee_id' => $karim['id'], 'status' => 'present']])->assertOk()->assertJsonPath('meta.changed', 0);
        $save('2026-11-10', [['employee_id' => $karim['id'], 'status' => 'absent', 'note' => 'No call']])->assertOk()->assertJsonPath('meta.changed', 1);
        $save('2026-11-10', [['employee_id' => $karim['id'], 'status' => 'late', 'note' => 'Came at noon']])->assertOk()->assertJsonPath('meta.changed', 1);
        $save('2026-11-17', [['employee_id' => $karim['id'], 'status' => 'present']])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['date']]]);
        $save('2026-11-15', [['employee_id' => $karim['id'], 'status' => 'leave']])->assertStatus(422);
        $save('2026-11-15', [['employee_id' => $other['id'], 'status' => 'present']])->assertStatus(422);
        $save('2026-11-15', [['employee_id' => $karim['id'], 'status' => 'present', 'clock_in_at' => '2026-11-15T10:00:00+06:00', 'clock_out_at' => '2026-11-15T09:00:00+06:00']])->assertStatus(422);
        // Keeping an approved leave row as leave is fine.
        $save('2026-11-16', [['employee_id' => $rina['id'], 'status' => 'leave']])->assertOk()->assertJsonPath('meta.changed', 0);

        $audits = AuditLog::query()->withoutGlobalScopes()->where('action', 'attendance.marked')->get();
        $this->assertCount(3, $audits);
        $correction = $audits->first(fn (AuditLog $a) => ($a->old_values['status'] ?? null) === 'absent');
        $this->assertEquals(['status' => 'absent', 'note' => 'No call'], $correction->old_values);
        $this->assertEquals(['status' => 'late', 'note' => 'Came at noon'], $correction->new_values);

        // A branch manager may mark the sheet of their branch only.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$second->id]));
        $save('2026-11-16', [['employee_id' => $karim['id'], 'status' => 'absent']])->assertStatus(422);
    }

    public function test_clock_in_and_out_with_late_half_day_overtime_and_the_till_pin(): void
    {
        $this->at('2026-11-16 09:20');
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->setPin($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]), '2580');
        $helper = $this->setPin($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]), '1357');
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]);
        $this->actingAsUser($admin);
        $mine = $this->hireEmployee($branch->id, ['user_id' => $cashier->id]);
        $helperEmployee = $this->hireEmployee($branch->id, ['name' => 'Helper', 'phone' => '01711111111', 'user_id' => $helper->id]);
        $unlinked = $this->hireEmployee($branch->id, ['name' => 'No login', 'phone' => '01722222222']);

        // 09:20 is after 09:00 + 15 minutes' grace.
        $this->actingAsUser($cashier);
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out'])->assertStatus(422)->assertJsonPath('error.code', 'NOT_CLOCKED_IN');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in'])->assertOk()->assertJsonPath('data.status', 'late')->assertJsonPath('data.source', 'clock');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in'])->assertStatus(409)->assertJsonPath('error.code', 'ALREADY_CLOCKED_IN');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in', 'employee_id' => $helperEmployee['id'], 'pin' => '1357'])->assertForbidden();
        $this->at('2026-11-16 12:20');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out'])->assertOk()->assertJsonPath('data.status', 'half_day')->assertJsonPath('data.worked_minutes', 180);
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out'])->assertStatus(409)->assertJsonPath('error.code', 'ALREADY_CLOCKED_OUT');
        $this->getJson('/api/v1/hr/me')->assertOk()->assertJsonPath('data.today.status', 'half_day');

        // Next day: on time, long day → overtime suggested, approved only on the sheet.
        $this->at('2026-11-18 09:10');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in'])->assertOk()->assertJsonPath('data.status', 'present');
        $this->at('2026-11-18 19:40');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out'])->assertOk()->assertJsonPath('data.status', 'present')
            ->assertJsonPath('data.worked_minutes', 630)->assertJsonPath('data.suggested_overtime_minutes', 150)->assertJsonPath('data.overtime_minutes', 0);

        // A manager clocks the helper in at the counter with the helper's PIN.
        $this->actingAsUser($manager);
        $this->at('2026-11-18 19:42');
        $this->getJson("/api/v1/hr/attendance?branch_id={$branch->id}&date=2026-11-18")->assertOk();
        $this->putJson('/api/v1/hr/attendance', ['branch_id' => $branch->id, 'date' => '2026-11-18', 'rows' => [['employee_id' => $mine['id'], 'status' => 'present', 'overtime_minutes' => 120]]])
            ->assertOk()->assertJsonPath('data.rows.0.employee.id', $helperEmployee['id'])->assertJsonPath('data.rows.1.overtime_minutes', 120)->assertJsonPath('data.rows.1.suggested_overtime_minutes', 150);
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in', 'employee_id' => $helperEmployee['id']])->assertStatus(422)->assertJsonPath('error.code', 'PIN_REQUIRED');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in', 'employee_id' => $unlinked['id'], 'pin' => '1111'])->assertStatus(422)->assertJsonPath('error.code', 'NOT_LINKED_EMPLOYEE');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in', 'employee_id' => $helperEmployee['id'], 'pin' => '1357'])->assertOk()->assertJsonPath('data.employee_id', $helperEmployee['id'])->assertJsonPath('data.status', 'late');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in'])->assertStatus(422)->assertJsonPath('error.code', 'NOT_LINKED_EMPLOYEE');

        // Wrong PINs count down, then lock the PIN (the till's lockout).
        $this->at('2026-11-18 19:50');
        for ($i = 1; $i <= 4; $i++) {
            $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out', 'employee_id' => $helperEmployee['id'], 'pin' => '0000'])
                ->assertStatus(422)->assertJsonPath('error.code', 'PIN_INVALID')->assertJsonPath('error.details.attempts_left', 5 - $i);
        }
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out', 'employee_id' => $helperEmployee['id'], 'pin' => '0000'])->assertStatus(423)->assertJsonPath('error.code', 'PIN_LOCKED');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out', 'employee_id' => $helperEmployee['id'], 'pin' => '1357'])->assertStatus(423);

        $logged = AuditLog::query()->withoutGlobalScopes()->get()->map(fn ($a) => json_encode([$a->old_values, $a->new_values, $a->context]))->implode(' ');
        $this->assertStringNotContainsString('1357', $logged);
        $this->assertStringNotContainsString('pin_hash', $logged);
    }

    public function test_the_month_summary_counts_a_known_month(): void
    {
        $this->at('2026-12-02 10:00');
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $karim = $this->hireEmployee($branch->id);
        $late = $this->hireEmployee($branch->id, ['name' => 'Zara (joined late)', 'phone' => '01711111111', 'joined_on' => '2026-11-20']);
        $this->postJson('/api/v1/hr/holidays', ['date' => '2026-11-17', 'name' => 'Holiday'])->assertCreated();

        $mark = fn (string $date, array $row) => $this->putJson('/api/v1/hr/attendance', ['branch_id' => $branch->id, 'date' => $date, 'rows' => [$row + ['employee_id' => $karim['id']]]])->assertOk();
        $mark('2026-11-02', ['status' => 'present', 'clock_in_at' => '2026-11-02T09:00:00+06:00', 'clock_out_at' => '2026-11-02T17:00:00+06:00']);
        $mark('2026-11-03', ['status' => 'late', 'clock_in_at' => '2026-11-03T09:30:00+06:00', 'clock_out_at' => '2026-11-03T18:30:00+06:00', 'overtime_minutes' => 60]);
        $mark('2026-11-04', ['status' => 'half_day']);
        $mark('2026-11-05', ['status' => 'absent']);
        foreach ([['CL', '2026-11-09', '2026-11-10', false], ['UL', '2026-11-11', '2026-11-11', true]] as [$code, $from, $to, $half]) {
            $id = $this->postJson('/api/v1/hr/leave-requests', ['employee_id' => $karim['id'], 'leave_type_id' => $this->leaveType($code), 'starts_on' => $from, 'ends_on' => $to, 'half_day' => $half])->assertCreated()->json('data.id');
            $this->postJson("/api/v1/hr/leave-requests/{$id}/approve")->assertOk();
        }

        $rows = collect($this->getJson("/api/v1/hr/attendance/summary?branch_id={$branch->id}&month=2026-11")->assertOk()->json('data'))->keyBy('employee_id');
        $this->assertSame([
            'employee_id' => $karim['id'], 'code' => $karim['code'], 'name' => 'Karim Uddin', 'days_in_month' => 30, 'employment_days' => 30,
            'present' => 1, 'late' => 1, 'half_day' => 1, 'absent' => 1, 'leave_paid' => '2.0', 'leave_unpaid' => '0.5', 'holidays' => 1, 'weekly_off' => 4,
            'unmarked' => 18, 'worked_minutes' => 1020, 'worked_hours' => '17.00', 'overtime_minutes' => 60, 'overtime_hours' => '1.00',
            // HR3b: 09:30 against the usual 09:00 start; nobody left early.
            'late_minutes' => 30, 'early_leave' => 0, 'early_minutes' => 0,
        ], $rows[$karim['id']]);
        $this->assertSame(11, $rows[$late['id']]['employment_days']);
        $this->assertSame(2, $rows[$late['id']]['weekly_off']);
        $this->assertSame(9, $rows[$late['id']]['unmarked']);

        // The same contract without a request (HR2 payroll).
        $this->assertSame(array_values($rows->all()), app(AttendanceSummary::class)->forMonth($org->id, $branch->id, '2026-11'));

        $grid = $this->getJson("/api/v1/hr/reports/attendance-sheet?branch_id={$branch->id}&month=2026-11")->assertOk()->json('data');
        $this->assertCount(30, $grid['dates']);
        $days = collect($grid['employees'])->keyBy('id');
        $this->assertSame(['P', 'L', 'H', 'A', 'W', 'LV', 'LV', 'HO', ''], array_values(array_intersect_key($days[$karim['id']]['days'], array_flip(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-09', '2026-11-11', '2026-11-17', '2026-11-30']))));
        $this->assertNull($days[$late['id']]['days']['2026-11-19']);
        $this->assertSame('', $days[$late['id']]['days']['2026-11-23']);
    }

    private function leaveType(string $code): string
    {
        return collect($this->getJson('/api/v1/hr/leave-types')->assertOk()->json('data'))->firstWhere('code', $code)['id'];
    }
}
