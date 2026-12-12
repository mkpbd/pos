<?php

namespace App\Modules\Users\Tests\Feature;

use App\Modules\Branches\Infrastructure\Models\Branch;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Pos\Tests\Concerns\InteractsWithTills;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Application\Actions\SaveRole;
use App\Modules\Users\Application\Contracts\UserDirectory;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\Permission;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * AC1: roles held in one branch and per-user grant / deny overrides.
 */
class BranchRolesAndOverridesTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, InteractsWithTills, RefreshDatabase;

    /**
     * @param  list<string>  $permissions
     */
    private function role(Organization $org, string $name, array $permissions): Role
    {
        return $this->inTenant($org, fn () => app(SaveRole::class)(null, ['name' => $name, 'permissions' => $permissions]));
    }

    /**
     * @return array{org: Organization, admin: User, a: Branch, b: Branch}
     */
    private function twoBranches(): array
    {
        ['organization' => $org, 'admin' => $admin, 'branch' => $a] = $this->provisionTenant();

        return ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $this->createBranch($org, 'B2')];
    }

    public function test_a_branch_role_applies_only_while_working_in_its_branch(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $viewer = $this->role($org, 'User viewer', ['users.view']);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id, $b->id]);

        $this->actingAsUser($admin)->patchJson("/api/v1/users/{$cashier->id}", [
            'branch_roles' => [['branch_id' => $a->id, 'role_ids' => [$viewer->id]]],
        ])->assertOk()
            ->assertJsonPath('data.branch_roles.0.branch_id', $a->id)
            ->assertJsonPath('data.branch_roles.0.role_ids', [$viewer->id])
            ->assertJsonPath('data.branch_roles.0.roles.0.name', 'User viewer')
            ->assertJsonPath('data.roles.0.system_key', 'cashier');
        $audit = DB::table('audit_logs')->where('action', 'user.updated')->latest('created_at')->first();
        $this->assertStringContainsString($viewer->id, (string) $audit->new_values);

        $this->actingAsUser($cashier);
        $this->withHeader('X-Branch-Id', $a->id)->getJson('/api/v1/users')->assertOk();
        $this->withHeader('X-Branch-Id', $b->id)->getJson('/api/v1/users')->assertForbidden();
        $this->withHeaders(['X-Branch-Id' => ''])->getJson('/api/v1/users')->assertForbidden();

        // /me: `permissions` in the active branch; the per-branch map for the switcher; every branch listed.
        $me = $this->withHeader('X-Branch-Id', $b->id)->getJson('/api/v1/auth/me')->assertOk();
        $this->assertNotContains('users.view', $me->json('data.permissions'));
        $this->assertContains('users.view', $me->json('data.branch_permissions.'.$a->id));
        $this->assertNotContains('users.view', $me->json('data.branch_permissions.'.$b->id));
        $this->assertContains('pos.sell', $me->json('data.branch_permissions.'.$b->id));
        $this->assertCount(2, $me->json('data.branches'));

        // Users without branch roles get an empty map (JSON object).
        $this->actingAsUser($admin)->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.branch_permissions', []);
        $this->assertStringContainsString('"branch_permissions":{}', $this->getJson('/api/v1/auth/me')->getContent());
    }

    public function test_users_with_branch_roles_see_only_the_selected_branch(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $viewer = $this->role($org, 'User viewer', ['users.view']);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id, $b->id]);
        $plain = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id, $b->id]);
        $this->actingAsUser($admin)->patchJson("/api/v1/users/{$cashier->id}", [
            'branch_roles' => [['branch_id' => $a->id, 'role_ids' => [$viewer->id]]],
        ])->assertOk();

        $this->actingAsUser($cashier);
        $this->withHeader('X-Branch-Id', $a->id)->getJson('/api/v1/branches')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $a->id);
        $this->withHeader('X-Branch-Id', $b->id)->getJson('/api/v1/branches')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $b->id);
        $this->withHeaders(['X-Branch-Id' => ''])->getJson('/api/v1/branches')->assertOk()->assertJsonCount(2, 'data');

        // Unchanged for users without branch roles.
        $this->actingAsUser($plain)->withHeader('X-Branch-Id', $a->id)->getJson('/api/v1/branches')->assertOk()->assertJsonCount(2, 'data');
    }

    public function test_access_to_all_branches_only_comes_from_org_wide_roles_or_a_grant(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a] = $this->twoBranches();
        $everywhere = $this->role($org, 'Everywhere', ['branches.access_all', 'users.view']);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id]);

        $this->actingAsUser($admin)->patchJson("/api/v1/users/{$cashier->id}", [
            'branch_roles' => [['branch_id' => $a->id, 'role_ids' => [$everywhere->id]]],
        ])->assertOk();

        $user = $cashier->fresh();
        $this->assertArrayHasKey('users.view', $user->permissionNamesFor($a->id));
        $this->assertArrayNotHasKey('branches.access_all', $user->permissionNamesFor($a->id));
        $this->assertSame([$a->id], $user->workableBranchIds());

        $this->patchJson("/api/v1/users/{$cashier->id}", [
            'permission_overrides' => [['permission' => 'branches.access_all', 'effect' => 'grant']],
        ])->assertOk()->assertJsonPath('data.permission_overrides', [['permission' => 'branches.access_all', 'effect' => 'grant']]);
        $this->assertNull($cashier->fresh()->workableBranchIds());
    }

    public function test_a_deny_beats_every_role_and_a_grant_adds_a_permission(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a] = $this->twoBranches();
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$a->id]);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id]);
        $viewer = $this->role($org, 'User viewer', ['users.view']);

        $this->actingAsUser($admin);
        $this->patchJson("/api/v1/users/{$manager->id}", [
            'branch_roles' => [['branch_id' => $a->id, 'role_ids' => [$viewer->id]]],
            'permission_overrides' => [['permission' => 'users.view', 'effect' => 'deny']],
        ])->assertOk()->assertJsonPath('data.permission_overrides.0.effect', 'deny');
        $this->patchJson("/api/v1/users/{$cashier->id}", [
            'permission_overrides' => [['permission' => 'users.view', 'effect' => 'grant']],
        ])->assertOk();
        $this->assertDatabaseHas('permission_user', ['user_id' => $cashier->id, 'permission_name' => 'users.view', 'effect' => 'grant', 'created_by' => $admin->id]);

        $this->actingAsUser($manager)->withHeader('X-Branch-Id', $a->id)->getJson('/api/v1/users')->assertForbidden();
        $this->actingAsUser($cashier)->withHeader('X-Branch-Id', $a->id)->getJson('/api/v1/users')->assertOk();
        $this->actingAsUser($cashier)->getJson('/api/v1/users')->assertOk();

        // Lifting the deny (an empty set replaces the overrides).
        $this->actingAsUser($admin)->patchJson("/api/v1/users/{$manager->id}", ['permission_overrides' => []])
            ->assertOk()->assertJsonPath('data.permission_overrides', []);
        $this->actingAsUser($manager)->getJson('/api/v1/users')->assertOk();
    }

    public function test_overrides_are_validated(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a] = $this->twoBranches();
        $secondAdmin = $this->createUserWithRole($org, SystemRole::OrganizationAdmin);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id]);
        $adminRoleId = Role::query()->withoutGlobalScopes()->where('organization_id', $org->id)->where('system_key', 'organization_admin')->value('id');

        $this->actingAsUser($admin);
        $this->patchJson("/api/v1/users/{$secondAdmin->id}", ['permission_overrides' => [['permission' => 'users.view', 'effect' => 'deny']]])
            ->assertStatus(422)->assertJsonPath('error.code', 'OVERRIDE_NOT_ALLOWED');
        $this->assertDatabaseMissing('permission_user', ['user_id' => $secondAdmin->id]);

        $this->patchJson("/api/v1/users/{$cashier->id}", ['permission_overrides' => [['permission' => 'nope.unknown', 'effect' => 'grant']]])
            ->assertStatus(422)->assertJsonPath('error.code', 'VALIDATION_FAILED');
        $this->patchJson("/api/v1/users/{$cashier->id}", ['permission_overrides' => [['permission' => 'users.view', 'effect' => 'maybe']]])
            ->assertStatus(422)->assertJsonPath('error.code', 'VALIDATION_FAILED');

        // A user with a deny cannot become an Organization Admin (org-wide or in a branch) while it stands.
        $this->patchJson("/api/v1/users/{$cashier->id}", ['permission_overrides' => [['permission' => 'sales.view', 'effect' => 'deny']]])->assertOk();
        $this->patchJson("/api/v1/users/{$cashier->id}", ['role_ids' => [$adminRoleId]])
            ->assertStatus(422)->assertJsonPath('error.code', 'OVERRIDE_NOT_ALLOWED');
        $this->patchJson("/api/v1/users/{$cashier->id}", ['branch_roles' => [['branch_id' => $a->id, 'role_ids' => [$adminRoleId]]]])
            ->assertStatus(422)->assertJsonPath('error.code', 'OVERRIDE_NOT_ALLOWED');
        $this->assertFalse($cashier->fresh()->roles()->where('system_key', 'organization_admin')->exists());
    }

    public function test_overrides_of_permissions_removed_from_the_catalog_are_ignored(): void
    {
        ['org' => $org, 'a' => $a] = $this->twoBranches();
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id]);
        Permission::query()->create(['name' => 'legacy.reports', 'module' => 'legacy', 'description' => 'Removed later']);
        DB::table('permission_user')->insert(['user_id' => $cashier->id, 'permission_name' => 'legacy.reports', 'effect' => 'grant']);
        $this->assertArrayHasKey('legacy.reports', $cashier->fresh()->permissionNamesFor(null));

        $this->artisan('pos:permissions:sync')->assertSuccessful();

        $this->assertDatabaseMissing('permissions', ['name' => 'legacy.reports']);
        $this->assertDatabaseHas('permission_user', ['user_id' => $cashier->id, 'permission_name' => 'legacy.reports']);
        $this->assertArrayNotHasKey('legacy.reports', $cashier->fresh()->permissionNamesFor(null));
        $this->assertArrayNotHasKey('legacy.reports', $cashier->fresh()->maxPermissionNames());
    }

    public function test_the_escalation_guard_covers_branch_roles_and_overrides(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $hrRole = $this->role($org, 'HR', ['users.view', 'users.manage', 'branches.view']);
        $rolesViewer = $this->role($org, 'Roles viewer', ['roles.view']);
        $viewer = $this->role($org, 'User viewer', ['users.view']);
        $hr = $this->createUserWithRole($org, $hrRole, [$a->id, $b->id]);
        $target = $this->createUserWithRole($org, $viewer, [$a->id, $b->id]);
        $this->actingAsUser($admin)->patchJson("/api/v1/users/{$hr->id}", [
            'branch_roles' => [['branch_id' => $a->id, 'role_ids' => [$rolesViewer->id]]],
        ])->assertOk();

        $this->actingAsUser($hr);
        // Not held in branch B.
        $this->patchJson("/api/v1/users/{$target->id}", ['branch_roles' => [['branch_id' => $b->id, 'role_ids' => [$rolesViewer->id]]]])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION')
            ->assertJsonPath('error.details.branch_id', $b->id)
            ->assertJsonPath('error.details.permissions', ['roles.view']);
        // Held only through a branch role: not enough to grant (or block) org-wide.
        $this->patchJson("/api/v1/users/{$target->id}", ['permission_overrides' => [['permission' => 'roles.view', 'effect' => 'grant']]])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION');
        $this->patchJson("/api/v1/users/{$target->id}", ['permission_overrides' => [['permission' => 'roles.view', 'effect' => 'deny']]])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION');
        // Own branch roles and overrides are off limits.
        $this->patchJson("/api/v1/users/{$hr->id}", ['branch_roles' => []])
            ->assertStatus(422)->assertJsonPath('error.code', 'CANNOT_MODIFY_OWN_ACCESS');
        $this->patchJson("/api/v1/users/{$hr->id}", ['permission_overrides' => []])
            ->assertStatus(422)->assertJsonPath('error.code', 'CANNOT_MODIFY_OWN_ACCESS');

        // Held in branch A: assignable there.
        $this->patchJson("/api/v1/users/{$target->id}", ['branch_roles' => [['branch_id' => $a->id, 'role_ids' => [$rolesViewer->id]]]])
            ->assertOk();
        // From now on the target holds roles.view somewhere, which HR does not hold org-wide.
        $this->patchJson("/api/v1/users/{$target->id}", ['name' => 'Renamed'])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION');

        // While working in A, branch B is out of reach for HR (one branch at a time).
        $this->withHeader('X-Branch-Id', $a->id)->postJson('/api/v1/users', [
            'name' => 'New', 'email' => 'new@acme.test', 'password' => 'password1',
            'role_ids' => [$viewer->id], 'branch_ids' => [$b->id],
            'branch_roles' => [['branch_id' => $b->id, 'role_ids' => [$viewer->id]]],
        ])->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION');
        $this->assertDatabaseMissing('users', ['email' => 'new@acme.test']);
    }

    public function test_branch_roles_and_memberships_stay_consistent(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $viewer = $this->role($org, 'User viewer', ['users.view']);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id]);

        $this->actingAsUser($admin);
        // A role in B makes the user a member of B.
        $branchIds = $this->patchJson("/api/v1/users/{$cashier->id}", ['branch_roles' => [['branch_id' => $b->id, 'role_ids' => [$viewer->id]]]])
            ->assertOk()->json('data.branch_ids');
        $this->assertEqualsCanonicalizing([$a->id, $b->id], $branchIds);

        // The role keeps the custom role in use.
        $this->deleteJson("/api/v1/roles/{$viewer->id}")->assertStatus(422)->assertJsonPath('error.code', 'ROLE_IN_USE');

        // Leaving B drops the roles held there.
        $this->patchJson("/api/v1/users/{$cashier->id}", ['branch_ids' => [$a->id]])
            ->assertOk()->assertJsonPath('data.branch_roles', []);
        $this->assertDatabaseMissing('branch_role_user', ['user_id' => $cashier->id]);
        $this->deleteJson("/api/v1/roles/{$viewer->id}")->assertNoContent();
    }

    public function test_a_user_is_created_with_branch_roles_and_overrides(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $viewer = $this->role($org, 'User viewer', ['users.view']);
        $cashierRole = Role::query()->withoutGlobalScopes()->where('organization_id', $org->id)->where('system_key', 'cashier')->value('id');

        $this->actingAsUser($admin)->postJson('/api/v1/users', [
            'name' => 'Rina', 'email' => 'rina@acme.test', 'password' => 'password1',
            'role_ids' => [$cashierRole], 'branch_ids' => [$a->id],
            'branch_roles' => [['branch_id' => $b->id, 'role_ids' => [$viewer->id]]],
            'permission_overrides' => [['permission' => 'returns.create', 'effect' => 'deny']],
        ])->assertCreated()
            ->assertJsonPath('data.branch_roles.0.branch_id', $b->id)
            ->assertJsonPath('data.permission_overrides', [['permission' => 'returns.create', 'effect' => 'deny']]);

        $rina = User::query()->withoutGlobalScopes()->where('email', 'rina@acme.test')->sole();
        $this->assertEqualsCanonicalizing([$a->id, $b->id], $rina->assignedBranchIds());
        $this->assertArrayNotHasKey('returns.create', $rina->permissionNamesFor(null));
        $this->assertArrayHasKey('users.view', $rina->permissionNamesFor($b->id));
        $this->assertArrayNotHasKey('users.view', $rina->permissionNamesFor($a->id));
    }

    public function test_roles_and_branches_of_another_organization_are_rejected(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a] = $this->twoBranches();
        ['organization' => $other, 'branch' => $otherBranch] = $this->provisionTenant('Other Shop');
        $foreignRole = $this->role($other, 'Theirs', ['users.view']);
        $ownRole = $this->role($org, 'Ours', ['users.view']);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id]);

        $this->actingAsUser($admin);
        $this->patchJson("/api/v1/users/{$cashier->id}", ['branch_roles' => [['branch_id' => $a->id, 'role_ids' => [$foreignRole->id]]]])
            ->assertStatus(422)->assertJsonPath('error.code', 'VALIDATION_FAILED');
        $this->patchJson("/api/v1/users/{$cashier->id}", ['branch_roles' => [['branch_id' => $otherBranch->id, 'role_ids' => [$ownRole->id]]]])
            ->assertStatus(422)->assertJsonPath('error.code', 'VALIDATION_FAILED');
        $this->assertDatabaseMissing('branch_role_user', ['user_id' => $cashier->id]);
        $this->assertDatabaseMissing('branch_user', ['user_id' => $cashier->id, 'branch_id' => $otherBranch->id]);
    }

    public function test_people_to_notify_in_a_branch_include_branch_role_holders(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $stockViewer = $this->role($org, 'Stock viewer', ['inventory.view']);
        $holder = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id, $b->id]);
        $denied = $this->createUserWithRole($org, SystemRole::BranchManager, [$a->id]);
        $this->actingAsUser($admin)->patchJson("/api/v1/users/{$holder->id}", [
            'branch_roles' => [['branch_id' => $a->id, 'role_ids' => [$stockViewer->id]]],
        ])->assertOk();
        $this->patchJson("/api/v1/users/{$denied->id}", ['permission_overrides' => [['permission' => 'inventory.view', 'effect' => 'deny']]])->assertOk();

        $users = app(UserDirectory::class);
        $ids = fn ($collection) => $collection->map(fn ($u) => $u->getAuthIdentifier())->all();

        $inA = $ids($users->withPermissionInBranch($org->id, 'inventory.view', $a->id));
        $this->assertContains($holder->id, $inA);
        $this->assertContains($admin->id, $inA);
        $this->assertNotContains($denied->id, $inA);
        $this->assertNotContains($holder->id, $ids($users->withPermissionInBranch($org->id, 'inventory.view', $b->id)));
        $this->assertNotContains($holder->id, $ids($users->withPermission($org->id, 'inventory.view')));
        $this->assertNotContains($denied->id, $ids($users->withPermission($org->id, 'inventory.view')));
    }

    public function test_manager_pin_approvals_use_the_store_branch(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $discounts = $this->role($org, 'Discount approver', ['sales.discount']);
        $store = $this->mainStoreId($org); // in branch A
        $supervisor = $this->setPin($this->createUserWithRole($org, SystemRole::Cashier, [$a->id, $b->id]));
        $elsewhere = $this->setPin($this->createUserWithRole($org, SystemRole::Cashier, [$a->id, $b->id]));
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id]);

        $this->actingAsUser($admin);
        $this->patchJson("/api/v1/users/{$supervisor->id}", ['branch_roles' => [['branch_id' => $a->id, 'role_ids' => [$discounts->id]]]])->assertOk();
        $this->patchJson("/api/v1/users/{$elsewhere->id}", ['branch_roles' => [['branch_id' => $b->id, 'role_ids' => [$discounts->id]]]])->assertOk();

        $this->actingAsUser($cashier);
        $approvers = $this->getJson("/api/v1/pos/approvers?action=discount&store_id={$store}")->assertOk()->json('data');
        $this->assertContains($supervisor->id, array_column($approvers, 'id'));
        $this->assertNotContains($elsewhere->id, array_column($approvers, 'id'));

        $this->postJson('/api/v1/pos/approvals', [
            'action' => 'discount', 'approver_id' => $supervisor->id, 'pin' => '2580', 'store_id' => $store,
        ])->assertCreated();
        $this->postJson('/api/v1/pos/approvals', [
            'action' => 'discount', 'approver_id' => $elsewhere->id, 'pin' => '2580', 'store_id' => $store,
        ])->assertStatus(422)->assertJsonPath('error.code', 'APPROVER_NOT_ALLOWED');
    }
}
