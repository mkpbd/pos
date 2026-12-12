<?php

namespace App\Modules\Hr\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Hr\Infrastructure\Models\RosterEntry;
use App\Modules\Hr\Tests\Concerns\InteractsWithHr;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * HR3a duty roster: shifts (night shifts past midnight, codes, breaks, in-use protection), the
 * branch roster grid (save, clear, validation, audit, branch isolation), copying a week forward,
 * permissions, the employee's own roster and the printed roster. November 2026: the 1st is a
 * Sunday; Fridays (the default weekly off) are 6, 13, 20, 27.
 */
class RosterTest extends TestCase
{
    use InteractsWithHr, InteractsWithTenancy, ReadsExports, RefreshDatabase;

    private function at(string $localTime): void
    {
        $this->travelTo(CarbonImmutable::parse($localTime, 'Asia/Dhaka'));
    }

    /**
     * @param  array<string, mixed>  $attributes
     * @return array<string, mixed>
     */
    private function shift(array $attributes = []): array
    {
        return $this->postJson('/api/v1/hr/shifts', $attributes + ['name' => 'Morning', 'code' => 'm', 'starts_at' => '09:00', 'ends_at' => '17:00', 'break_minutes' => 60])
            ->assertCreated()->json('data');
    }

    /**
     * @param  list<array<string, mixed>>  $cells
     */
    private function saveRoster(string $branchId, array $cells): TestResponse
    {
        return $this->putJson('/api/v1/hr/roster', ['branch_id' => $branchId, 'cells' => $cells]);
    }

    public function test_shifts_are_created_with_night_shifts_and_protected_once_on_the_roster(): void
    {
        $this->at('2026-11-16 10:00');
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $second = $this->createBranch($org, 'B2');
        $this->actingAsUser($admin);

        $morning = $this->shift();
        $this->assertSame('M', $morning['code']);
        $this->assertSame(420, $morning['work_minutes']);
        $this->assertFalse($morning['crosses_midnight']);
        $night = $this->shift(['name' => 'Night', 'code' => 'N', 'starts_at' => '22:00', 'ends_at' => '06:00', 'break_minutes' => 30, 'color' => '#1e3a8a', 'branch_id' => $second->id]);
        $this->assertTrue($night['crosses_midnight']);
        $this->assertSame(450, $night['work_minutes']);

        $this->postJson('/api/v1/hr/shifts', ['name' => 'Again', 'code' => 'M', 'starts_at' => '10:00', 'ends_at' => '18:00'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['code']]]);
        $this->postJson('/api/v1/hr/shifts', ['name' => 'Zero', 'code' => 'Z', 'starts_at' => '10:00', 'ends_at' => '10:00'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['ends_at']]]);
        $this->postJson('/api/v1/hr/shifts', ['name' => 'Short', 'code' => 'S', 'starts_at' => '10:00', 'ends_at' => '11:00', 'break_minutes' => 60])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['break_minutes']]]);
        $this->postJson('/api/v1/hr/shifts', ['name' => 'Bad', 'code' => 'B B', 'starts_at' => '10:00', 'ends_at' => '11:00'])->assertStatus(422);

        // Filtered by branch: every-branch shifts plus that branch's own.
        $this->getJson("/api/v1/hr/shifts?branch_id={$branch->id}")->assertOk()->assertJsonCount(1, 'data');
        $this->getJson("/api/v1/hr/shifts?branch_id={$second->id}")->assertOk()->assertJsonCount(2, 'data')->assertJsonPath('data.0.code', 'M')->assertJsonPath('data.1.code', 'N');

        $karim = $this->hireEmployee($branch->id);
        $this->saveRoster($branch->id, [['employee_id' => $karim['id'], 'date' => '2026-11-17', 'kind' => 'shift', 'shift_id' => $morning['id']]])->assertOk();
        $this->deleteJson("/api/v1/hr/shifts/{$morning['id']}")->assertStatus(409)->assertJsonPath('error.code', 'SHIFT_IN_USE');
        // Used at the main branch, so it cannot be limited to the second one.
        $this->putJson("/api/v1/hr/shifts/{$morning['id']}", ['name' => 'Morning', 'code' => 'M', 'starts_at' => '09:00', 'ends_at' => '17:00', 'branch_id' => $second->id])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['branch_id']]]);
        $this->putJson("/api/v1/hr/shifts/{$morning['id']}", ['name' => 'Morning', 'code' => 'M', 'starts_at' => '08:00', 'ends_at' => '16:00', 'is_active' => false])
            ->assertOk()->assertJsonPath('data.starts_at', '08:00')->assertJsonPath('data.is_active', false)->assertJsonPath('data.break_minutes', 60);
        $this->getJson("/api/v1/hr/shifts?branch_id={$branch->id}&active=1")->assertOk()->assertJsonCount(0, 'data');
        $this->deleteJson("/api/v1/hr/shifts/{$night['id']}")->assertNoContent();

        $this->assertSame(1, AuditLog::query()->withoutGlobalScopes()->where('action', 'shift.updated')->count());
        $this->assertSame(1, AuditLog::query()->withoutGlobalScopes()->where('action', 'shift.deleted')->count());

        // Another organization neither sees nor changes them.
        ['admin' => $otherAdmin] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($otherAdmin);
        $this->getJson('/api/v1/hr/shifts')->assertOk()->assertJsonCount(0, 'data');
        $this->putJson("/api/v1/hr/shifts/{$morning['id']}", ['name' => 'X', 'code' => 'X', 'starts_at' => '09:00', 'ends_at' => '17:00'])->assertNotFound();
    }

    public function test_the_roster_grid_saves_clears_and_validates_cells(): void
    {
        $this->at('2026-11-16 10:00');
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $second = $this->createBranch($org, 'B2');
        $this->actingAsUser($admin);
        $morning = $this->shift();
        $night = $this->shift(['name' => 'Night', 'code' => 'N', 'starts_at' => '22:00', 'ends_at' => '06:00', 'break_minutes' => 30]);
        $elsewhere = $this->shift(['name' => 'B2 only', 'code' => 'B2', 'starts_at' => '12:00', 'ends_at' => '20:00', 'branch_id' => $second->id]);
        $off = $this->shift(['name' => 'Old', 'code' => 'OLD', 'starts_at' => '07:00', 'ends_at' => '15:00', 'is_active' => false]);
        $karim = $this->hireEmployee($branch->id);
        $rina = $this->hireEmployee($branch->id, ['name' => 'Rina', 'phone' => '01711111111', 'joined_on' => '2026-11-18']);
        $other = $this->hireEmployee($second->id, ['name' => 'Other', 'phone' => '01722222222']);
        $this->postJson('/api/v1/hr/holidays', ['date' => '2026-11-19', 'name' => 'Founders day'])->assertCreated();

        $this->saveRoster($branch->id, [
            ['employee_id' => $karim['id'], 'date' => '2026-11-16', 'kind' => 'shift', 'shift_id' => $morning['id']],
            ['employee_id' => $karim['id'], 'date' => '2026-11-17', 'kind' => 'shift', 'shift_id' => $night['id'], 'note' => 'Stock count'],
            ['employee_id' => $karim['id'], 'date' => '2026-11-18', 'kind' => 'off'],
            ['employee_id' => $rina['id'], 'date' => '2026-11-18', 'kind' => 'shift', 'shift_id' => $morning['id']],
        ])->assertOk()->assertJsonPath('meta.changed', 4)
            ->assertJsonPath('data.from', '2026-11-16')->assertJsonPath('data.to', '2026-11-18');

        $grid = $this->getJson("/api/v1/hr/roster?branch_id={$branch->id}&from=2026-11-15&to=2026-11-21")->assertOk()
            ->assertJsonCount(7, 'data.days')->assertJsonCount(2, 'data.rows')
            ->assertJsonPath('data.days.4.day', 'holiday')->assertJsonPath('data.days.4.holiday', 'Founders day')
            ->assertJsonPath('data.days.5.day', 'weekly_off')
            ->assertJsonPath('data.defaults.work_starts_at', '09:00')->assertJsonPath('data.defaults.weekly_off_days', [5])
            ->assertJsonPath('data.rows.0.employee.name', 'Karim Uddin')
            ->assertJsonPath('data.rows.0.cells.2026-11-16.shift_id', $morning['id'])
            ->assertJsonPath('data.rows.0.cells.2026-11-17.note', 'Stock count')
            ->assertJsonPath('data.rows.0.cells.2026-11-18.kind', 'off')
            ->assertJsonPath('data.rows.0.totals.shift_days', 2)->assertJsonPath('data.rows.0.totals.off_days', 1)
            ->assertJsonPath('data.rows.0.totals.hours', '14.50')
            ->assertJsonPath('data.rows.1.employee.joined_on', '2026-11-18')
            ->json('data');
        // Only shifts usable here: the second branch's own one is not offered.
        $this->assertSame(['M', 'N'], array_column($grid['shifts'], 'code'));

        // Unchanged cells count 0; a note is kept when not sent; null clears a cell.
        $this->saveRoster($branch->id, [['employee_id' => $karim['id'], 'date' => '2026-11-17', 'kind' => 'shift', 'shift_id' => $night['id']]])->assertOk()->assertJsonPath('meta.changed', 0);
        $this->saveRoster($branch->id, [['employee_id' => $karim['id'], 'date' => '2026-11-18', 'kind' => null]])->assertOk()->assertJsonPath('meta.changed', 1);
        $this->assertSame(3, RosterEntry::query()->count());

        $cell = fn (array $over) => $over + ['employee_id' => $karim['id'], 'date' => '2026-11-20', 'kind' => 'shift', 'shift_id' => $morning['id']];
        $this->saveRoster($branch->id, [$cell(['employee_id' => $other['id']])])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['cells.0.employee_id']]]);
        $this->saveRoster($branch->id, [$cell(['employee_id' => $rina['id'], 'date' => '2026-11-17'])])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['cells.0.employee_id']]]);
        $this->saveRoster($branch->id, [$cell(['shift_id' => $off['id']])])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['cells.0.shift_id']]]);
        $this->saveRoster($branch->id, [$cell(['shift_id' => $elsewhere['id']])])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['cells.0.shift_id']]]);
        $this->saveRoster($branch->id, [$cell(['shift_id' => null])])->assertStatus(422);
        $this->saveRoster($branch->id, [$cell([]), $cell(['kind' => 'off', 'shift_id' => null])])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['cells.1.date']]]);
        $this->saveRoster($branch->id, [$cell([]), $cell(['date' => '2027-01-05'])])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['cells']]]);
        $this->getJson("/api/v1/hr/roster?branch_id={$branch->id}&from=2026-11-01&to=2026-12-31")->assertStatus(422);

        $audits = AuditLog::query()->withoutGlobalScopes()->where('action', 'roster.updated')->get();
        $this->assertCount(5, $audits);
        $cleared = $audits->first(fn (AuditLog $a) => $a->new_values === [] || $a->new_values === null);
        $this->assertSame('off', $cleared->old_values['kind']);

        // A branch manager of the second branch sees and writes only that branch.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$second->id]));
        $this->getJson("/api/v1/hr/roster?branch_id={$branch->id}&from=2026-11-15&to=2026-11-21")->assertStatus(422);
        $this->saveRoster($branch->id, [$cell([])])->assertStatus(422);
        $this->saveRoster($second->id, [['employee_id' => $other['id'], 'date' => '2026-11-20', 'kind' => 'shift', 'shift_id' => $elsewhere['id']]])->assertOk()->assertJsonPath('meta.changed', 1);
        $this->postJson('/api/v1/hr/shifts', ['name' => 'X', 'code' => 'X', 'starts_at' => '09:00', 'ends_at' => '17:00'])->assertForbidden();

        // A cashier has no roster access.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]));
        $this->getJson("/api/v1/hr/roster?branch_id={$branch->id}&from=2026-11-15&to=2026-11-21")->assertForbidden();
        $this->getJson('/api/v1/hr/shifts')->assertForbidden();
    }

    public function test_a_week_is_copied_forward_without_touching_kept_days(): void
    {
        $this->at('2026-11-16 10:00');
        ['admin' => $admin, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $morning = $this->shift();
        $evening = $this->shift(['name' => 'Evening', 'code' => 'E', 'starts_at' => '14:00', 'ends_at' => '22:00']);
        $karim = $this->hireEmployee($branch->id);
        $rina = $this->hireEmployee($branch->id, ['name' => 'Rina', 'phone' => '01711111111']);

        // Week of Sat 14 – Fri 20: Karim mornings with Friday off, Rina evenings on Sat–Mon.
        $cells = [];
        foreach (['14', '15', '16', '17', '18', '19'] as $d) {
            $cells[] = ['employee_id' => $karim['id'], 'date' => "2026-11-{$d}", 'kind' => 'shift', 'shift_id' => $morning['id']];
        }
        $cells[] = ['employee_id' => $karim['id'], 'date' => '2026-11-20', 'kind' => 'off'];
        foreach (['14', '15', '16'] as $d) {
            $cells[] = ['employee_id' => $rina['id'], 'date' => "2026-11-{$d}", 'kind' => 'shift', 'shift_id' => $evening['id']];
        }
        $this->saveRoster($branch->id, $cells)->assertOk()->assertJsonPath('meta.changed', 10);
        // Already planned: Karim on the evening shift next Sunday.
        $this->saveRoster($branch->id, [['employee_id' => $karim['id'], 'date' => '2026-11-22', 'kind' => 'shift', 'shift_id' => $evening['id']]])->assertOk();
        // Rina leaves on 28 November.
        $this->postJson("/api/v1/hr/employees/{$rina['id']}/leave-company", ['left_on' => '2026-11-28', 'status' => 'resigned', 'reason' => 'Moved away'])->assertOk();

        $copy = fn (array $over) => $this->postJson('/api/v1/hr/roster/copy', $over + [
            'branch_id' => $branch->id, 'source_from' => '2026-11-14', 'source_to' => '2026-11-20', 'target_from' => '2026-11-21', 'target_to' => '2026-12-04',
        ]);
        // 2 weeks × 10 cells = 20: Karim's 22nd kept; Rina works her last day (28th), 29th and 30th skipped.
        $copy([])->assertOk()->assertJsonPath('data.created', 17)->assertJsonPath('data.updated', 0)->assertJsonPath('data.skipped', 3);
        $grid = fn () => $this->getJson("/api/v1/hr/roster?branch_id={$branch->id}&from=2026-11-21&to=2026-12-04")->assertOk();
        $grid()->assertJsonPath('data.rows.0.cells.2026-11-22.shift_id', $evening['id'])
            ->assertJsonPath('data.rows.0.cells.2026-11-27.kind', 'off')
            ->assertJsonPath('data.rows.0.cells.2026-12-04.kind', 'off')
            ->assertJsonPath('data.rows.0.cells.2026-11-28.shift_id', $morning['id'])
            ->assertJsonPath('data.rows.1.cells.2026-11-23.shift_id', $evening['id'])
            ->assertJsonPath('data.rows.1.cells.2026-11-24', null);
        // Again: nothing new; with overwrite the kept Sunday becomes a morning.
        $copy([])->assertOk()->assertJsonPath('data.created', 0)->assertJsonPath('data.skipped', 20);
        $copy(['overwrite' => true])->assertOk()->assertJsonPath('data.created', 0)->assertJsonPath('data.updated', 1);
        $grid()->assertJsonPath('data.rows.0.cells.2026-11-22.shift_id', $morning['id']);

        $copy(['target_from' => '2026-11-20'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['target_from']]]);
        $copy(['source_from' => '2026-11-01'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['source_to']]]);
        $copy(['target_to' => '2027-02-01'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['target_to']]]);
    }

    public function test_staff_see_their_own_roster_and_the_roster_prints(): void
    {
        $this->at('2026-11-16 10:00');
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $this->actingAsUser($admin);
        $night = $this->shift(['name' => 'Night', 'code' => 'N', 'starts_at' => '22:00', 'ends_at' => '06:00']);
        $mine = $this->hireEmployee($branch->id, ['user_id' => $cashier->id]);
        $this->saveRoster($branch->id, [
            ['employee_id' => $mine['id'], 'date' => '2026-11-17', 'kind' => 'shift', 'shift_id' => $night['id'], 'note' => 'Guard duty'],
            ['employee_id' => $mine['id'], 'date' => '2026-11-18', 'kind' => 'off'],
        ])->assertOk();

        $pdf = $this->fakePdfRenderer();
        $this->get("/api/v1/hr/roster/print?branch_id={$branch->id}&from=2026-11-15&to=2026-11-21")
            ->assertOk()->assertHeader('Content-Type', 'application/pdf')
            ->assertHeader('Content-Disposition', 'inline; filename="duty-roster-2026-11-15-to-2026-11-21.pdf"');
        $html = $pdf->lastHtml();
        $this->assertStringContainsString('Duty roster', $html);
        $this->assertStringContainsString('Karim Uddin', $html);
        $this->assertStringContainsString('22:00–06:00', $html);
        $this->assertStringContainsString('ends next day', $html);

        $this->actingAsUser($cashier);
        $this->getJson('/api/v1/hr/me/roster')->assertOk()
            ->assertJsonPath('data.employee.id', $mine['id'])
            ->assertJsonPath('data.from', '2026-11-16')->assertJsonPath('data.to', '2026-11-29')
            ->assertJsonCount(14, 'data.days')
            ->assertJsonPath('data.days.0.kind', null)
            ->assertJsonPath('data.days.1.kind', 'shift')->assertJsonPath('data.days.1.shift.code', 'N')->assertJsonPath('data.days.1.shift.crosses_midnight', true)
            ->assertJsonPath('data.days.1.note', 'Guard duty')
            ->assertJsonPath('data.days.2.kind', 'off')
            ->assertJsonPath('data.days.4.day', 'weekly_off')
            ->assertJsonPath('data.defaults.work_hours_per_day', '8.00');
        $this->getJson('/api/v1/hr/me/roster?from=2026-11-01&to=2026-12-31')->assertStatus(422);
        $this->get("/api/v1/hr/roster/print?branch_id={$branch->id}&from=2026-11-15&to=2026-11-21")->assertForbidden();

        $this->actingAsUser($admin);
        $this->getJson('/api/v1/hr/me/roster')->assertStatus(422)->assertJsonPath('error.code', 'NOT_LINKED_EMPLOYEE');
    }
}
