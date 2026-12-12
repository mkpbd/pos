<?php

namespace App\Modules\Hr\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Hr\Infrastructure\Models\AttendanceDay;
use App\Modules\Hr\Tests\Concerns\InteractsWithHr;
use App\Modules\Pos\Tests\Concerns\InteractsWithTills;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * HR3b attendance against the duty roster: the clock judged by the shift (late / early minutes,
 * overtime beyond the shift, a night shift clocked out the next morning or clocked in after
 * midnight), roster days off and shifts on weekly offs in the sheet and the month summary,
 * manual time corrections with a reason, the fingerprint device CSV import (dry run, real,
 * unchanged, corrected rows kept) and the late / absence report. November 2026 in Dhaka:
 * Fridays (weekly off) are 6, 13, 20, 27.
 */
class AttendanceRosterTest extends TestCase
{
    use InteractsWithHr, InteractsWithTenancy, InteractsWithTills, RefreshDatabase;

    private function at(string $localTime): void
    {
        $this->travelTo(CarbonImmutable::parse($localTime, 'Asia/Dhaka'));
    }

    /**
     * @param  array<string, mixed>  $attributes
     * @return array<string, mixed>
     */
    private function shift(array $attributes): array
    {
        return $this->postJson('/api/v1/hr/shifts', $attributes)->assertCreated()->json('data');
    }

    /**
     * @param  list<array<string, mixed>>  $cells
     */
    private function roster(string $branchId, array $cells): void
    {
        $this->putJson('/api/v1/hr/roster', ['branch_id' => $branchId, 'cells' => $cells])->assertOk();
    }

    private function import(string $branchId, string $csv, bool $dryRun = false): TestResponse
    {
        return $this->post('/api/v1/hr/attendance/import', [
            'branch_id' => $branchId,
            'file' => UploadedFile::fake()->createWithContent('punches.csv', $csv),
            'dry_run' => $dryRun ? '1' : '0',
        ], ['Accept' => 'application/json']);
    }

    public function test_the_clock_is_judged_by_the_rostered_shift_and_night_shifts_span_midnight(): void
    {
        $this->at('2026-11-16 10:00');
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->setPin($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]), '2580');
        $helper = $this->setPin($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]), '1357');
        $this->actingAsUser($admin);
        $night = $this->shift(['name' => 'Night', 'code' => 'N', 'starts_at' => '22:00', 'ends_at' => '06:00', 'break_minutes' => 30]);
        $morning = $this->shift(['name' => 'Morning', 'code' => 'M', 'starts_at' => '09:00', 'ends_at' => '17:00', 'break_minutes' => 60]);
        $karim = $this->hireEmployee($branch->id, ['user_id' => $cashier->id]);
        $rina = $this->hireEmployee($branch->id, ['name' => 'Rina', 'phone' => '01711111111', 'user_id' => $helper->id]);
        $this->roster($branch->id, [
            ['employee_id' => $karim['id'], 'date' => '2026-11-16', 'kind' => 'shift', 'shift_id' => $night['id']],
            ['employee_id' => $karim['id'], 'date' => '2026-11-17', 'kind' => 'shift', 'shift_id' => $morning['id']],
            ['employee_id' => $karim['id'], 'date' => '2026-11-18', 'kind' => 'off'],
            ['employee_id' => $karim['id'], 'date' => '2026-11-20', 'kind' => 'shift', 'shift_id' => $morning['id']],
            ['employee_id' => $rina['id'], 'date' => '2026-11-16', 'kind' => 'shift', 'shift_id' => $night['id']],
        ]);

        // Karim: 22:20 is after 22:00 + 15 minutes' grace — late by 20 minutes on the night shift.
        $this->actingAsUser($cashier);
        $this->at('2026-11-16 22:20');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in'])->assertOk()
            ->assertJsonPath('data.date', '2026-11-16')->assertJsonPath('data.status', 'late')->assertJsonPath('data.late_minutes', 20)->assertJsonPath('data.shift_id', $night['id']);
        // Before clocking out the next morning, "me" shows yesterday's open night shift and today's duty.
        $this->at('2026-11-17 05:30');
        $this->getJson('/api/v1/hr/me')->assertOk()->assertJsonPath('data.date', '2026-11-17')->assertJsonPath('data.today.date', '2026-11-16')
            ->assertJsonPath('data.duty.shift.code', 'M')->assertJsonPath('data.duty.starts_at', '09:00');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out'])->assertOk()
            ->assertJsonPath('data.date', '2026-11-16')->assertJsonPath('data.worked_minutes', 430)->assertJsonPath('data.early_minutes', 30)->assertJsonPath('data.suggested_overtime_minutes', 0);
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out'])->assertStatus(422)->assertJsonPath('error.code', 'NOT_CLOCKED_IN');
        // The morning shift: 10 minutes within the grace, 90 minutes beyond the shift's 420 working minutes.
        $this->at('2026-11-17 09:10');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in'])->assertOk()->assertJsonPath('data.date', '2026-11-17')->assertJsonPath('data.status', 'present')->assertJsonPath('data.late_minutes', 10);
        $this->at('2026-11-17 17:40');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out'])->assertOk()->assertJsonPath('data.worked_minutes', 510)->assertJsonPath('data.suggested_overtime_minutes', 90)->assertJsonPath('data.early_minutes', 0);

        // Rina arrives after midnight for her night shift: the row is the 16th's, 150 minutes late.
        $this->actingAsUser($helper);
        $this->at('2026-11-17 00:30');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in'])->assertOk()->assertJsonPath('data.date', '2026-11-16')->assertJsonPath('data.status', 'late')->assertJsonPath('data.late_minutes', 150);
        $this->at('2026-11-17 06:00');
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'out'])->assertOk()->assertJsonPath('data.date', '2026-11-16')->assertJsonPath('data.worked_minutes', 330)->assertJsonPath('data.status', 'late');

        // The sheet: a rostered day off defaults to weekly off; a shift on a Friday is a working (unmarked) day.
        $this->actingAsUser($admin);
        $this->at('2026-11-21 10:00');
        $sheet = fn (string $date) => $this->getJson("/api/v1/hr/attendance?branch_id={$branch->id}&date={$date}")->assertOk();
        $sheet('2026-11-18')->assertJsonPath('data.day', null)->assertJsonPath('data.rows.0.status', 'weekly_off')->assertJsonPath('data.rows.0.duty.kind', 'off')->assertJsonPath('data.rows.1.status', null);
        $sheet('2026-11-20')->assertJsonPath('data.day', 'weekly_off')->assertJsonPath('data.rows.0.status', null)->assertJsonPath('data.rows.0.duty.shift.code', 'M')->assertJsonPath('data.rows.1.status', 'weekly_off');
        $sheet('2026-11-16')->assertJsonPath('data.rows.0.late_minutes', 20)->assertJsonPath('data.rows.0.early_minutes', 30)->assertJsonPath('data.rows.0.duty.shift.crosses_midnight', true)->assertJsonPath('data.rows.0.corrected_at', null);

        // Correcting the clock times of a clocked row needs a reason; the minutes are judged again.
        $save = fn (array $row) => $this->putJson('/api/v1/hr/attendance', ['branch_id' => $branch->id, 'date' => '2026-11-17', 'rows' => [$row + ['employee_id' => $karim['id'], 'status' => 'present']]]);
        $save(['clock_in_at' => '2026-11-17T03:30:00Z'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['rows.0.note']]]);
        $save(['clock_in_at' => '2026-11-17T03:30:00Z', 'note' => 'Device missed the punch'])->assertOk()->assertJsonPath('meta.changed', 1)
            ->assertJsonPath('data.rows.0.late_minutes', 30)->assertJsonPath('data.rows.0.worked_minutes', 490)->assertJsonPath('data.rows.0.source', 'clock');
        $this->assertNotNull(AttendanceDay::query()->where('employee_id', $karim['id'])->where('date', '2026-11-17')->value('corrected_at'));
        $this->assertSame(1, AuditLog::query()->withoutGlobalScopes()->where('action', 'attendance.marked')->count());
        // Overtime alone is not a time change: no reason needed.
        $save(['overtime_minutes' => 60])->assertOk()->assertJsonPath('data.rows.0.overtime_minutes', 60);

        // The month: Karim's late minutes (20 + 30), one early leave, the roster off day counted as weekly off, the Friday shift as unmarked.
        $rows = collect($this->getJson("/api/v1/hr/attendance/summary?branch_id={$branch->id}&month=2026-11")->assertOk()->json('data'))->keyBy('employee_id');
        $this->assertSame(['present' => 1, 'late' => 1, 'weekly_off' => 4, 'late_minutes' => 50, 'early_leave' => 1, 'early_minutes' => 30], collect($rows[$karim['id']])->only(['present', 'late', 'weekly_off', 'late_minutes', 'early_leave', 'early_minutes'])->all());
        // Rina: the four Fridays; Karim: three Fridays off plus the rostered day off (the Friday shift is a working day).
        $this->assertSame(4, $rows[$rina['id']]['weekly_off']);
        $this->assertSame(1, $rows[$rina['id']]['late']);
    }

    public function test_device_punches_are_imported_per_duty_day_and_corrected_rows_are_kept(): void
    {
        $this->at('2026-11-19 12:00');
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $this->actingAsUser($admin);
        $night = $this->shift(['name' => 'Night', 'code' => 'N', 'starts_at' => '22:00', 'ends_at' => '06:00', 'break_minutes' => 30]);
        $karim = $this->hireEmployee($branch->id);
        $rina = $this->hireEmployee($branch->id, ['name' => 'Rina', 'phone' => '01711111111']);
        $this->assertSame('EMP-000001', $karim['code']);
        $this->roster($branch->id, [['employee_id' => $karim['id'], 'date' => '2026-11-16', 'kind' => 'shift', 'shift_id' => $night['id']]]);

        // A device log: device user 1 = EMP-000001; mixed date formats; one unknown user; one unreadable time.
        $csv = "No,Name,Time,State\n"
            ."1,Karim,2026-11-16 21:55:00,C/In\n"
            ."1,Karim,2026-11-17 06:05:00,C/Out\n"
            ."2,Rina,16/11/2026 09:20,C/In\n"
            ."2,Rina,16/11/2026 16:00,C/Out\n"
            ."2,Rina,2026-11-17 09:00:00,C/In\n"
            ."9,Ghost,2026-11-17 09:00:00,C/In\n"
            ."2,Rina,bad time,C/In\n";

        $this->actingAsUser($cashier);
        $this->import($branch->id, $csv, dryRun: true)->assertForbidden();
        $this->actingAsUser($admin);
        $this->import($branch->id, "Name,Verify\nKarim,Fingerprint\n")->assertStatus(422)->assertJsonPath('error.code', 'IMPORT_BAD_HEADERS');

        $dry = $this->import($branch->id, $csv, dryRun: true)->assertOk()->json('data');
        $this->assertSame(['dry_run' => true, 'rows' => 7, 'employees' => 2, 'days' => 3, 'created' => 3, 'updated' => 0, 'unchanged' => 0], collect($dry)->only(['dry_run', 'rows', 'employees', 'days', 'created', 'updated', 'unchanged'])->all());
        $this->assertSame(['9'], $dry['unknown_ids']);
        $this->assertSame([['line' => 8, 'reason' => 'unreadable time "bad time"']], $dry['bad_rows']);
        $this->assertCount(3, $dry['preview']);
        $this->assertSame(0, AttendanceDay::query()->count());

        $this->import($branch->id, $csv)->assertOk()->assertJsonPath('data.created', 3)->assertJsonPath('data.dry_run', false);
        $sheet = fn (string $date) => $this->getJson("/api/v1/hr/attendance?branch_id={$branch->id}&date={$date}")->assertOk()->json('data.rows');
        // Karim's night shift: in at 21:55, out at 06:05 the next morning → the 16th; 490 worked, 40 beyond the 450 of the shift.
        $karimDay = $sheet('2026-11-16')[0];
        $this->assertSame(['present', 'import', 0, 0, 490, 40], [$karimDay['status'], $karimDay['source'], $karimDay['late_minutes'], $karimDay['early_minutes'], $karimDay['worked_minutes'], $karimDay['suggested_overtime_minutes']]);
        $this->assertSame('2026-11-16T15:55:00+00:00', $karimDay['clock_in_at']);
        // Rina on the usual hours: 20 minutes late, left 60 minutes before 17:00.
        $rinaDay = $sheet('2026-11-16')[1];
        $this->assertSame(['late', 20, 60, 400], [$rinaDay['status'], $rinaDay['late_minutes'], $rinaDay['early_minutes'], $rinaDay['worked_minutes']]);
        $this->assertSame(['present', null], [$sheet('2026-11-17')[1]['status'], $sheet('2026-11-17')[1]['clock_out_at']]);
        $this->assertSame(3, AuditLog::query()->withoutGlobalScopes()->where('action', 'attendance.imported')->count());

        // The late / absence report: Rina's late and early day on the 16th; Karim has no late day (only unmarked ones).
        $report = collect($this->getJson("/api/v1/hr/reports/late-absence?branch_id={$branch->id}&month=2026-11")->assertOk()->json('data'))->keyBy('employee_id');
        $this->assertSame(['late' => 1, 'late_minutes' => 20, 'early_leave' => 1, 'early_minutes' => 60], collect($report[$rina['id']])->only(['late', 'late_minutes', 'early_leave', 'early_minutes'])->all());
        $this->assertSame(0, $report[$karim['id']]['late']);
        $rinaDays = collect($report[$rina['id']]['days'])->keyBy('date');
        $this->assertSame(['late', 20, 60, null], [$rinaDays['2026-11-16']['status'], $rinaDays['2026-11-16']['late_minutes'], $rinaDays['2026-11-16']['early_minutes'], $rinaDays['2026-11-16']['shift']]);
        $this->assertArrayNotHasKey('2026-11-17', $rinaDays->all());
        $this->getJson("/api/v1/hr/reports/late-absence?branch_id={$branch->id}&month=2026-11")->assertJsonMissingPath('data.0.days.0.employee');

        // The same file again changes nothing; a row corrected by hand is left alone afterwards.
        $this->import($branch->id, $csv)->assertOk()->assertJsonPath('data.unchanged', 3)->assertJsonPath('data.updated', 0);
        $this->putJson('/api/v1/hr/attendance', ['branch_id' => $branch->id, 'date' => '2026-11-16', 'rows' => [['employee_id' => $rina['id'], 'status' => 'present', 'clock_out_at' => '2026-11-16T11:00:00Z', 'note' => 'Stayed till 5, device was off']]])
            ->assertOk()->assertJsonPath('data.rows.1.early_minutes', 0);
        $again = $this->import($branch->id, $csv)->assertOk()->json('data');
        $this->assertSame(['unchanged' => 2, 'updated' => 0], ['unchanged' => $again['unchanged'], 'updated' => $again['updated']]);
        $this->assertSame(1, $again['skipped']['corrected']);
        $this->assertSame('present', $sheet('2026-11-16')[1]['status']);

    }
}
