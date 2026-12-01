<?php

namespace App\Modules\Hr\Tests\Feature;

use App\Modules\Hr\Infrastructure\Models\AttendanceDay;
use App\Modules\Hr\Infrastructure\Notifications\HrNotification;
use App\Modules\Hr\Tests\Concerns\InteractsWithHr;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * HR1 §4: leave types seeded once, requests (working days, half day, overlap, balance, earned
 * accrual with carry forward), approval writing leave days, cancelling, notifications, permissions.
 * November 2026: the 1st is a Sunday, Fridays are 6, 13, 20, 27.
 */
class LeaveTest extends TestCase
{
    use InteractsWithHr, InteractsWithTenancy, RefreshDatabase;

    public function test_default_leave_types_are_seeded_once_and_editable(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);

        $types = collect($this->getJson('/api/v1/hr/leave-types')->assertOk()->json('data'));
        $this->assertSame(['CL', 'EL', 'ML', 'SL', 'UL'], $types->sortBy('code')->pluck('code')->values()->all());
        $earned = $types->firstWhere('code', 'EL');
        $this->assertSame(['earned', null, '60.0', true], [$earned['accrual'], $earned['days_per_year'], $earned['carry_forward_max'], $earned['paid']]);
        $this->assertSame(['10.0', '112.0', false], [$types->firstWhere('code', 'CL')['days_per_year'], $types->firstWhere('code', 'ML')['days_per_year'], $types->firstWhere('code', 'UL')['paid']]);

        $this->putJson('/api/v1/hr/leave-types/'.$types->firstWhere('code', 'CL')['id'], ['days_per_year' => '12'])->assertOk()->assertJsonPath('data.days_per_year', '12.0');
        $this->postJson('/api/v1/hr/leave-types', ['name' => 'Casual leave', 'code' => 'CL2'])->assertStatus(422);
        $this->deleteJson('/api/v1/hr/leave-types/'.$types->firstWhere('code', 'UL')['id'])->assertNoContent();
        $this->getJson('/api/v1/hr/settings')->assertOk()->assertJsonPath('data.weekly_off_days', [5]);
        $this->assertCount(4, $this->getJson('/api/v1/hr/leave-types')->json('data'));
        $this->assertSame(4, DB::table('leave_types')->count());
    }

    public function test_requests_count_working_days_and_are_refused_on_overlap_and_balance(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-01 10:00', 'Asia/Dhaka'));
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $this->actingAsUser($admin);
        $employee = $this->hireEmployee($branch->id, ['user_id' => $cashier->id]);
        $colleague = $this->hireEmployee($branch->id, ['name' => 'Colleague', 'phone' => '01711111111']);
        $this->postJson('/api/v1/hr/holidays', ['date' => '2026-11-17', 'name' => 'Holiday'])->assertCreated();
        $casual = $this->leaveType('CL');

        $this->actingAsUser($cashier);
        $ask = fn (array $data) => $this->postJson('/api/v1/hr/leave-requests', $data + ['leave_type_id' => $casual]);
        // Sun 15 … Sat 21 without the holiday (17th) and Friday (20th).
        $week = $ask(['starts_on' => '2026-11-15', 'ends_on' => '2026-11-21', 'reason' => 'Family wedding'])->assertCreated()
            ->assertJsonPath('data.days', '5.0')->assertJsonPath('data.status', 'pending')->assertJsonPath('data.employee.id', $employee['id'])->json('data');
        $ask(['starts_on' => '2026-11-24', 'ends_on' => '2026-11-24', 'half_day' => true])->assertCreated()->assertJsonPath('data.days', '0.5');
        $ask(['starts_on' => '2026-11-24', 'ends_on' => '2026-11-25', 'half_day' => true])->assertStatus(422);
        $ask(['starts_on' => '2026-11-20', 'ends_on' => '2026-11-20'])->assertStatus(422)->assertJsonPath('error.code', 'NO_WORKING_DAYS');
        $ask(['starts_on' => '2026-11-19', 'ends_on' => '2026-11-19'])->assertStatus(422)->assertJsonPath('error.code', 'LEAVE_OVERLAP');
        // 10 − 5 − 0.5 pending = 4.5 left; Wed 25 … Tue 1 Dec is 6 working days.
        $ask(['starts_on' => '2026-11-25', 'ends_on' => '2026-12-01'])->assertStatus(422)
            ->assertJsonPath('error.code', 'LEAVE_BALANCE_EXCEEDED')->assertJsonPath('error.details.balance', '4.5')->assertJsonPath('error.details.requested', '6.0');

        // Own requests only, no approving, nobody else's leave.
        $this->postJson('/api/v1/hr/leave-requests', ['employee_id' => $colleague['id'], 'leave_type_id' => $casual, 'starts_on' => '2026-11-26', 'ends_on' => '2026-11-26'])->assertForbidden();
        $this->postJson("/api/v1/hr/leave-requests/{$week['id']}/approve")->assertForbidden();
        $this->getJson("/api/v1/hr/employees/{$colleague['id']}/leave-balances")->assertForbidden();
        $this->assertCount(2, $this->getJson('/api/v1/hr/leave-requests')->assertOk()->json('data'));
        $balance = collect($this->getJson("/api/v1/hr/employees/{$employee['id']}/leave-balances?year=2026")->assertOk()->json('data.balances'))->keyBy('leave_type.code');
        $this->assertSame(['10.0', '0.0', '0.0', '5.5', '10.0'], [$balance['CL']['entitled'], $balance['CL']['carried_forward'], $balance['CL']['taken'], $balance['CL']['pending'], $balance['CL']['remaining']]);
        $this->assertNull($balance['UL']['remaining']);

        $this->actingAsUser($admin);
        $this->postJson('/api/v1/hr/leave-requests', ['employee_id' => $colleague['id'], 'leave_type_id' => $casual, 'starts_on' => '2026-11-19', 'ends_on' => '2026-11-19'])->assertCreated();
        $this->assertCount(3, $this->getJson('/api/v1/hr/leave-requests?status=pending')->json('data'));
        $this->assertCount(1, $this->getJson("/api/v1/hr/leave-requests?employee_id={$colleague['id']}")->json('data'));
    }

    public function test_earned_leave_accrues_from_days_worked_and_carries_forward(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-06-01 10:00', 'Asia/Dhaka'));
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $employee = $this->hireEmployee($branch->id, ['joined_on' => '2025-01-01']);
        // 18 days worked in 2025 → 1 day; 36 in 2026 so far → 2 days.
        $rows = [];
        foreach ([['2025-03-01', 18], ['2026-02-01', 36]] as [$from, $count]) {
            for ($i = 0; $i < $count; $i++) {
                $rows[] = ['id' => (string) Str::uuid(), 'organization_id' => $org->id, 'branch_id' => $branch->id, 'employee_id' => $employee['id'], 'date' => CarbonImmutable::parse($from)->addDays($i)->toDateString(),
                    'status' => 'present', 'source' => 'sheet', 'created_at' => now(), 'updated_at' => now()];
            }
        }
        DB::table('attendance_days')->insert($rows);

        $balance = collect($this->getJson("/api/v1/hr/employees/{$employee['id']}/leave-balances")->assertOk()->assertJsonPath('data.year', 2026)->json('data.balances'))->keyBy('leave_type.code');
        $this->assertSame(['2.0', '1.0', '3.0'], [$balance['EL']['entitled'], $balance['EL']['carried_forward'], $balance['EL']['remaining']]);
        $this->assertSame('0.0', $balance['CL']['carried_forward']);

        $earned = $this->leaveType('EL');
        // Sun 7 … Thu 11 June = 5 working days > 3.
        $this->postJson('/api/v1/hr/leave-requests', ['employee_id' => $employee['id'], 'leave_type_id' => $earned, 'starts_on' => '2026-06-07', 'ends_on' => '2026-06-11'])
            ->assertStatus(422)->assertJsonPath('error.code', 'LEAVE_BALANCE_EXCEEDED')->assertJsonPath('error.details.balance', '3.0');
        $this->postJson('/api/v1/hr/leave-requests', ['employee_id' => $employee['id'], 'leave_type_id' => $earned, 'starts_on' => '2026-06-07', 'ends_on' => '2026-06-09'])->assertCreated();

        $register = $this->getJson('/api/v1/hr/reports/leave-register?year=2026')->assertOk()->json('data.employees.0');
        $this->assertSame('3.0', collect($register['balances'])->firstWhere('leave_type.code', 'EL')['pending']);
    }

    public function test_approval_writes_leave_days_cancelling_removes_them_and_people_are_notified(): void
    {
        Notification::fake();
        $this->travelTo(CarbonImmutable::parse('2026-11-01 10:00', 'Asia/Dhaka'));
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $other = $this->createBranch($org, 'B2');
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]);
        $elsewhere = $this->createUserWithRole($org, SystemRole::BranchManager, [$other->id]);
        $this->actingAsUser($admin);
        $employee = $this->hireEmployee($branch->id, ['user_id' => $cashier->id]);
        $this->postJson('/api/v1/hr/holidays', ['date' => '2026-11-17', 'name' => 'Holiday'])->assertCreated();
        $casual = $this->leaveType('CL');

        $this->actingAsUser($cashier);
        $week = $this->postJson('/api/v1/hr/leave-requests', ['leave_type_id' => $casual, 'starts_on' => '2026-11-15', 'ends_on' => '2026-11-21'])->assertCreated()->json('data');
        Notification::assertSentTo($manager, HrNotification::class, fn (HrNotification $n) => $n->type === 'hr.leave_requested' && $n->payload['leave_request_id'] === $week['id']);
        Notification::assertNotSentTo([$cashier, $elsewhere], HrNotification::class);

        $this->actingAsUser($elsewhere);
        $this->postJson("/api/v1/hr/leave-requests/{$week['id']}/approve")->assertNotFound();
        $this->assertCount(0, $this->getJson('/api/v1/hr/leave-requests')->json('data'));

        $this->actingAsUser($manager);
        $this->postJson("/api/v1/hr/leave-requests/{$week['id']}/approve", ['note' => 'Enjoy'])->assertOk()
            ->assertJsonPath('data.status', 'approved')->assertJsonPath('data.decided_by.id', $manager->id)->assertJsonPath('data.decision_note', 'Enjoy');
        $this->postJson("/api/v1/hr/leave-requests/{$week['id']}/reject")->assertStatus(422)->assertJsonPath('error.code', 'LEAVE_NOT_PENDING');
        Notification::assertSentTo($cashier, HrNotification::class, fn (HrNotification $n) => $n->type === 'hr.leave_approved');
        $days = AttendanceDay::query()->withoutGlobalScopes()->where('leave_request_id', $week['id'])->orderBy('date')->get();
        $this->assertSame(['2026-11-15', '2026-11-16', '2026-11-18', '2026-11-19', '2026-11-21'], $days->map(fn ($d) => $d->date->toDateString())->all());
        $this->assertSame(['leave'], $days->pluck('status')->unique()->values()->all());
        $this->assertSame(['leave'], $days->pluck('source')->unique()->values()->all());

        // On the 18th the employee cancels: only the days after today go.
        $this->travelTo(CarbonImmutable::parse('2026-11-18 10:00', 'Asia/Dhaka'));
        $this->actingAsUser($cashier);
        $this->postJson("/api/v1/hr/leave-requests/{$week['id']}/cancel")->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->assertSame(['2026-11-15', '2026-11-16', '2026-11-18'], AttendanceDay::query()->withoutGlobalScopes()->where('leave_request_id', $week['id'])->orderBy('date')->get()->map(fn ($d) => $d->date->toDateString())->all());
        $this->postJson("/api/v1/hr/leave-requests/{$week['id']}/cancel")->assertStatus(422)->assertJsonPath('error.code', 'LEAVE_NOT_CANCELLABLE');

        // A manager cancels an approved request: every leave day goes; a rejected one notifies the employee.
        $next = $this->postJson('/api/v1/hr/leave-requests', ['leave_type_id' => $casual, 'starts_on' => '2026-11-22', 'ends_on' => '2026-11-23'])->assertCreated()->json('data');
        $later = $this->postJson('/api/v1/hr/leave-requests', ['leave_type_id' => $casual, 'starts_on' => '2026-11-29', 'ends_on' => '2026-11-29'])->assertCreated()->json('data');
        $this->actingAsUser($manager);
        $this->postJson("/api/v1/hr/leave-requests/{$next['id']}/approve")->assertOk();
        $this->assertSame(2, AttendanceDay::query()->withoutGlobalScopes()->where('leave_request_id', $next['id'])->count());
        $this->postJson("/api/v1/hr/leave-requests/{$next['id']}/cancel")->assertOk();
        $this->assertSame(0, AttendanceDay::query()->withoutGlobalScopes()->where('leave_request_id', $next['id'])->count());
        $this->postJson("/api/v1/hr/leave-requests/{$later['id']}/reject", ['note' => 'Stock count that day'])->assertOk()->assertJsonPath('data.status', 'rejected');
        Notification::assertSentTo($cashier, HrNotification::class, fn (HrNotification $n) => $n->type === 'hr.leave_rejected' && str_contains($n->payload['message'], 'Stock count'));

        // Another organization sees none of it.
        ['admin' => $stranger] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($stranger);
        $this->postJson("/api/v1/hr/leave-requests/{$later['id']}/cancel")->assertNotFound();
        $this->getJson("/api/v1/hr/employees/{$employee['id']}/leave-balances")->assertNotFound();
        $this->assertCount(0, $this->getJson('/api/v1/hr/leave-requests')->json('data'));
    }

    private function leaveType(string $code): string
    {
        return collect($this->getJson('/api/v1/hr/leave-types')->assertOk()->json('data'))->firstWhere('code', $code)['id'];
    }
}
