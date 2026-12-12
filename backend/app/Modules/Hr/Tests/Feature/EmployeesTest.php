<?php

namespace App\Modules\Hr\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Hr\Tests\Concerns\InteractsWithHr;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\Role;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * HR1 §1–§2: permissions, employees (masking in lists and audits, user links, leaving),
 * departments / designations, branch and tenant isolation.
 */
class EmployeesTest extends TestCase
{
    use InteractsWithHr, InteractsWithTenancy, RefreshDatabase;

    public function test_employees_are_created_with_codes_and_their_numbers_masked_in_lists_and_audits(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $sales = $this->postJson('/api/v1/hr/departments', ['name' => 'Sales'])->assertCreated()->json('data');
        $this->postJson('/api/v1/hr/departments', ['name' => 'sales'])->assertStatus(422);
        $cashierRole = $this->postJson('/api/v1/hr/designations', ['name' => 'Cashier'])->assertCreated()->json('data');

        $this->postJson('/api/v1/hr/employees', ['branch_id' => $branch->id, 'name' => 'X', 'phone' => '01712345678', 'employment_type' => 'permanent', 'joined_on' => '2025-01-01', 'payment_method' => 'bank'])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['bank_name', 'bank_account']]]);

        $karim = $this->hireEmployee($branch->id, [
            'nid' => '1990123456789', 'department_id' => $sales['id'], 'designation_id' => $cashierRole['id'],
            'payment_method' => 'bank', 'bank_name' => 'Dutch-Bangla Bank', 'bank_account' => '1231100045678',
            'mobile_wallet' => '+88 01812-345678', 'emergency_contact_name' => 'Rahima', 'emergency_contact_phone' => '01911222333',
        ]);
        $this->assertSame('EMP-000001', $karim['code']);
        $this->assertSame('1990123456789', $karim['nid']);
        $this->assertSame('01812345678', $karim['mobile_wallet']);
        $this->assertSame('Sales', $karim['department']['name']);
        $this->assertSame('EMP-000002', $this->hireEmployee($branch->id, ['name' => 'Salma Akter', 'phone' => '01799999999'])['code']);

        $row = collect($this->getJson('/api/v1/hr/employees?search=karim')->assertOk()->assertJsonPath('meta.pagination.total', 1)->json('data'))->first();
        $this->assertSame('••••6789', $row['nid']);
        $this->assertSame('••••5678', $row['bank_account']);
        $this->assertSame('018••••678', $row['mobile_wallet']);
        $this->assertSame('01712345678', $row['phone']);
        $this->getJson("/api/v1/hr/employees/{$karim['id']}")->assertOk()->assertJsonPath('data.nid', '1990123456789')->assertJsonPath('data.numbers_masked', false);
        $this->getJson('/api/v1/hr/employees?department_id='.$sales['id'])->assertJsonPath('meta.pagination.total', 1);

        $this->patchJson("/api/v1/hr/employees/{$karim['id']}", ['bank_account' => '9990000011112', 'nid' => '19901234567890'])->assertOk();

        // A branch manager sees the list and the profile, masked (no hr.manage).
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]));
        $this->getJson("/api/v1/hr/employees/{$karim['id']}")->assertOk()->assertJsonPath('data.nid', '••••7890')->assertJsonPath('data.numbers_masked', true);
        $this->patchJson("/api/v1/hr/employees/{$karim['id']}", ['name' => 'K'])->assertForbidden();

        $logged = AuditLog::query()->withoutGlobalScopes()->whereIn('action', ['employee.created', 'employee.updated'])->get()
            ->map(fn (AuditLog $a) => json_encode([$a->old_values, $a->new_values, $a->context]))->implode(' ');
        $this->assertStringContainsString('6789', $logged);
        foreach (['1990123456789', '19901234567890', '1231100045678', '9990000011112', '01812345678', '01712345678', '01911222333'] as $secret) {
            $this->assertStringNotContainsString($secret, $logged);
        }
    }

    public function test_permissions_and_branch_and_tenant_isolation(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $other = $this->createBranch($org, 'B2');
        $this->actingAsUser($admin);
        $here = $this->hireEmployee($branch->id);
        $there = $this->hireEmployee($other->id, ['name' => 'Other branch']);

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]));
        $this->getJson('/api/v1/hr/employees')->assertForbidden();
        $this->getJson("/api/v1/hr/employees/{$here['id']}")->assertForbidden();
        $this->postJson('/api/v1/hr/departments', ['name' => 'X'])->assertForbidden();
        $this->getJson('/api/v1/hr/settings')->assertForbidden();
        $this->getJson("/api/v1/hr/attendance?branch_id={$branch->id}")->assertForbidden();
        $this->putJson('/api/v1/hr/attendance', [])->assertForbidden();
        $this->getJson("/api/v1/hr/attendance/summary?branch_id={$branch->id}&month=2026-11")->assertForbidden();
        $this->getJson('/api/v1/hr/reports/leave-register')->assertForbidden();
        $this->getJson('/api/v1/hr/leave-types')->assertOk();
        $this->getJson('/api/v1/hr/me')->assertOk()->assertJsonPath('data.employee', null);
        $this->postJson('/api/v1/hr/attendance/clock', ['action' => 'in'])->assertStatus(422)->assertJsonPath('error.code', 'NOT_LINKED_EMPLOYEE');

        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]);
        $this->actingAsUser($manager);
        $this->assertSame([$here['id']], collect($this->getJson('/api/v1/hr/employees')->assertOk()->json('data'))->pluck('id')->all());
        $this->getJson("/api/v1/hr/employees/{$there['id']}")->assertNotFound();
        $this->getJson("/api/v1/hr/attendance?branch_id={$other->id}")->assertStatus(422);
        $this->getJson("/api/v1/hr/attendance?branch_id={$branch->id}")->assertOk();
        $this->postJson('/api/v1/hr/employees', ['branch_id' => $branch->id])->assertForbidden();
        $this->putJson('/api/v1/hr/settings', ['late_after_minutes' => 5])->assertForbidden();

        ['admin' => $stranger] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($stranger);
        $this->getJson("/api/v1/hr/employees/{$here['id']}")->assertNotFound();
        $this->assertSame(0, $this->getJson('/api/v1/hr/employees')->json('meta.pagination.total'));
        $this->patchJson("/api/v1/hr/employees/{$here['id']}", ['name' => 'Taken'])->assertNotFound();
    }

    /** AC0: a role that manages HR settings without hr.view can load the Settings page it may save. */
    public function test_hr_settings_and_leave_types_are_readable_by_whoever_manages_them(): void
    {
        ['organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $role = fn (string $name, array $permissions) => $this->inTenant($org, function () use ($name, $permissions) {
            $role = Role::query()->create(['name' => $name]);
            $role->permissions()->sync($permissions);

            return $role;
        });

        $this->actingAsUser($this->createUserWithRole($org, $role('HR settings only', ['hr.manage']), [$branch->id]));
        $this->getJson('/api/v1/hr/settings')->assertOk()
            ->assertJsonStructure(['data' => ['late_after_minutes', 'branches']])
            ->assertJsonMissingPath('data.absence_basis'); // payroll settings need payroll.view
        $this->getJson('/api/v1/hr/leave-types')->assertOk();
        $this->putJson('/api/v1/hr/settings', ['late_after_minutes' => 7])->assertOk()->assertJsonPath('data.late_after_minutes', 7);

        $this->actingAsUser($this->createUserWithRole($org, $role('Payroll settings only', ['payroll.manage']), [$branch->id]));
        $this->getJson('/api/v1/hr/settings')->assertOk()->assertJsonPath('data.late_after_minutes', 7);
        $this->getJson('/api/v1/hr/leave-types')->assertForbidden();

        $this->actingAsUser($this->createUserWithRole($org, $role('No HR', ['sales.view']), [$branch->id]));
        $this->getJson('/api/v1/hr/settings')->assertForbidden();
        $this->getJson('/api/v1/hr/leave-types')->assertForbidden();
    }

    public function test_a_user_links_to_one_employee_of_the_same_organization_and_employees_leave(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        ['admin' => $stranger] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($admin);

        $this->postJson('/api/v1/hr/employees', ['branch_id' => $branch->id, 'name' => 'A', 'phone' => '01712345678', 'employment_type' => 'daily', 'joined_on' => '2025-01-01', 'user_id' => $stranger->id])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['user_id']]]);
        $linked = $this->hireEmployee($branch->id, ['user_id' => $cashier->id]);
        $this->assertSame($cashier->id, $linked['user']['id']);
        $this->postJson('/api/v1/hr/employees', ['branch_id' => $branch->id, 'name' => 'B', 'phone' => '01712345679', 'employment_type' => 'daily', 'joined_on' => '2025-01-01', 'user_id' => $cashier->id])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['user_id']]]);

        $this->actingAsUser($cashier);
        $this->getJson('/api/v1/hr/me')->assertOk()->assertJsonPath('data.employee.id', $linked['id']);

        $this->actingAsUser($admin);
        $this->postJson("/api/v1/hr/employees/{$linked['id']}/leave-company", ['left_on' => '2024-12-31', 'status' => 'resigned', 'reason' => 'x'])->assertStatus(422);
        $this->postJson("/api/v1/hr/employees/{$linked['id']}/leave-company", ['left_on' => '2026-11-30', 'status' => 'fired', 'reason' => 'x'])->assertStatus(422);
        $this->postJson("/api/v1/hr/employees/{$linked['id']}/leave-company", ['left_on' => '2026-11-30', 'status' => 'resigned', 'reason' => 'Moved to Chattogram'])
            ->assertOk()->assertJsonPath('data.status', 'resigned')->assertJsonPath('data.left_on', '2026-11-30')->assertJsonPath('data.leaving_reason', 'Moved to Chattogram');
        $this->postJson("/api/v1/hr/employees/{$linked['id']}/leave-company", ['left_on' => '2026-11-30', 'status' => 'terminated', 'reason' => 'x'])
            ->assertStatus(422)->assertJsonPath('error.code', 'EMPLOYEE_ALREADY_LEFT');
        $this->getJson('/api/v1/hr/employees?status=resigned')->assertJsonPath('meta.pagination.total', 1);
        $this->assertTrue(AuditLog::query()->withoutGlobalScopes()->where('action', 'employee.left')->exists());
    }

    public function test_departments_and_designations_are_deleted_only_when_unused(): void
    {
        ['admin' => $admin, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $sales = $this->postJson('/api/v1/hr/departments', ['name' => 'Sales'])->json('data');
        $store = $this->postJson('/api/v1/hr/departments', ['name' => 'Store'])->json('data');
        $guard = $this->postJson('/api/v1/hr/designations', ['name' => 'Guard'])->json('data');
        $this->hireEmployee($branch->id, ['department_id' => $sales['id'], 'designation_id' => $guard['id']]);

        $this->putJson("/api/v1/hr/departments/{$store['id']}", ['name' => 'Warehouse'])->assertOk()->assertJsonPath('data.name', 'Warehouse');
        $this->putJson("/api/v1/hr/departments/{$store['id']}", ['name' => 'SALES'])->assertStatus(422);
        $this->getJson('/api/v1/hr/departments')->assertOk()->assertJsonPath('data.0.name', 'Sales')->assertJsonPath('data.0.employees', 1);
        $this->deleteJson("/api/v1/hr/departments/{$sales['id']}")->assertStatus(422)->assertJsonPath('error.code', 'IN_USE');
        $this->deleteJson("/api/v1/hr/designations/{$guard['id']}")->assertStatus(422)->assertJsonPath('error.code', 'IN_USE');
        $this->deleteJson("/api/v1/hr/departments/{$store['id']}")->assertNoContent();
        $this->assertCount(1, $this->getJson('/api/v1/hr/departments')->json('data'));
    }
}
