<?php

namespace App\Modules\Hr\Tests\Feature;

use App\Modules\Hr\Tests\Concerns\InteractsWithHr;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Audit 10 (docs/audit/modules/hr-payroll-audit.md), HR-01: nobody approves their own leave,
 * except the Organization Admin.
 */
class HrAuditFixesTest extends TestCase
{
    use InteractsWithHr, InteractsWithTenancy, RefreshDatabase;

    public function test_a_manager_cannot_approve_their_own_leave_but_can_approve_a_colleagues(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-01 10:00', 'Asia/Dhaka'));
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $this->actingAsUser($admin);
        $this->hireEmployee($branch->id, ['user_id' => $manager->id]);
        $this->hireEmployee($branch->id, ['user_id' => $cashier->id, 'name' => 'Colleague', 'phone' => '01711111111']);
        $casual = $this->casualLeave();

        $this->actingAsUser($cashier);
        $theirs = $this->postJson('/api/v1/hr/leave-requests', ['leave_type_id' => $casual, 'starts_on' => '2026-11-22', 'ends_on' => '2026-11-22'])
            ->assertCreated()->json('data.id');

        $this->actingAsUser($manager);
        $own = $this->postJson('/api/v1/hr/leave-requests', ['leave_type_id' => $casual, 'starts_on' => '2026-11-15', 'ends_on' => '2026-11-16'])
            ->assertCreated()->assertJsonPath('data.can_approve', false)->json('data.id');

        $list = collect($this->getJson('/api/v1/hr/leave-requests')->assertOk()->json('data'))->keyBy('id');
        $this->assertFalse($list[$own]['can_approve']);
        $this->assertTrue($list[$theirs]['can_approve']);

        $this->postJson("/api/v1/hr/leave-requests/{$own}/approve", [])->assertStatus(422)->assertJsonPath('error.code', 'SELF_APPROVAL');
        $this->assertSame('pending', collect($this->getJson('/api/v1/hr/leave-requests')->json('data'))->firstWhere('id', $own)['status']);
        $this->postJson("/api/v1/hr/leave-requests/{$theirs}/approve", [])->assertOk()->assertJsonPath('data.status', 'approved');
        // Rejecting one's own request stays possible (it only withdraws it).
        $this->postJson("/api/v1/hr/leave-requests/{$own}/reject", ['note' => 'Withdrawn'])->assertOk()->assertJsonPath('data.status', 'rejected');

        // Someone else (here the admin) approves a manager's leave.
        $again = $this->postJson('/api/v1/hr/leave-requests', ['leave_type_id' => $casual, 'starts_on' => '2026-11-29', 'ends_on' => '2026-11-29'])
            ->assertCreated()->json('data.id');
        $this->actingAsUser($admin);
        $this->postJson("/api/v1/hr/leave-requests/{$again}/approve", [])->assertOk()->assertJsonPath('data.status', 'approved');
    }

    public function test_the_organization_admin_may_approve_their_own_leave(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-01 10:00', 'Asia/Dhaka'));
        ['admin' => $admin, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $this->hireEmployee($branch->id, ['user_id' => $admin->id, 'name' => 'Owner']);

        $own = $this->postJson('/api/v1/hr/leave-requests', ['leave_type_id' => $this->casualLeave(), 'starts_on' => '2026-11-15', 'ends_on' => '2026-11-15'])
            ->assertCreated()->assertJsonPath('data.can_approve', true)->json('data.id');
        $this->postJson("/api/v1/hr/leave-requests/{$own}/approve", [])->assertOk()->assertJsonPath('data.status', 'approved');
    }

    private function casualLeave(): string
    {
        return collect($this->getJson('/api/v1/hr/leave-types')->assertOk()->json('data'))->firstWhere('code', 'CL')['id'];
    }
}
