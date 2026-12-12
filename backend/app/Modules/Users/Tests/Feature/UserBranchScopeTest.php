<?php

namespace App\Modules\Users\Tests\Feature;

use App\Modules\Branches\Infrastructure\Models\Branch;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Application\Actions\SaveRole;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Permission audit (BRANCH): a caller limited to some branches sees and manages only the members
 * of those branches (plus themself); saving a user keeps what lies outside the caller's branches.
 */
class UserBranchScopeTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    /**
     * @param  list<string>  $permissions
     */
    private function role(Organization $org, string $name, array $permissions): Role
    {
        return $this->inTenant($org, fn () => app(SaveRole::class)(null, ['name' => $name, 'permissions' => $permissions]));
    }

    /**
     * Branch A is the main branch; the provisioned admin is a member of it.
     *
     * @return array{org: Organization, admin: User, a: Branch, b: Branch}
     */
    private function twoBranches(): array
    {
        ['organization' => $org, 'admin' => $admin, 'branch' => $a] = $this->provisionTenant();

        return ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $this->createBranch($org, 'B2')];
    }

    /**
     * @return list<string>
     */
    private function listedIds(string $filters = ''): array
    {
        return $this->getJson('/api/v1/users?per_page=100'.$filters)->assertOk()->json('data.*.id');
    }

    public function test_a_branch_manager_sees_only_the_users_of_their_branches(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$a->id]);
        $inA = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id]);
        $inB = $this->createUserWithRole($org, SystemRole::Cashier, [$b->id]);
        $inBoth = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id, $b->id]);
        $nowhere = $this->createUserWithRole($org, SystemRole::Accountant);
        $adminElsewhere = $this->createUserWithRole($org, SystemRole::OrganizationAdmin); // every branch, member of none
        $cashierRole = Role::query()->withoutGlobalScopes()->where('organization_id', $org->id)->where('system_key', 'cashier')->value('id');

        $this->actingAsUser($manager);
        // The admin is a member of branch A, so shown (editing them is still refused).
        $this->assertEqualsCanonicalizing([$manager->id, $admin->id, $inA->id, $inBoth->id], $this->listedIds());
        $this->getJson('/api/v1/users?per_page=2')->assertOk()->assertJsonPath('meta.pagination.total', 4);
        $this->assertSame([], $this->listedIds('&search='.urlencode($inB->email)));
        $this->assertEqualsCanonicalizing([$inA->id, $inBoth->id], $this->listedIds('&role_id='.$cashierRole));
        $this->assertEqualsCanonicalizing([$manager->id, $admin->id, $inA->id, $inBoth->id], $this->listedIds('&branch_id='.$a->id));
        // A branch outside the caller's scope matches nobody (it would tell who else works there).
        $this->getJson('/api/v1/users?branch_id='.$b->id)->assertOk()
            ->assertJsonCount(0, 'data')->assertJsonPath('meta.pagination.total', 0);

        // A caller without branches sees only themself.
        $loner = $this->createUserWithRole($org, SystemRole::BranchManager);
        $this->actingAsUser($loner);
        $this->assertSame([$loner->id], $this->listedIds());

        // Access to every branch: the whole organization, as before.
        $this->actingAsUser($admin);
        $this->assertEqualsCanonicalizing(
            [$admin->id, $manager->id, $inA->id, $inB->id, $inBoth->id, $nowhere->id, $adminElsewhere->id, $loner->id],
            $this->listedIds(),
        );
    }

    public function test_memberships_and_branch_roles_outside_the_callers_branches_are_hidden(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $viewer = $this->role($org, 'User viewer', ['users.view']);
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$a->id]);
        $inBoth = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id, $b->id]);
        $roleInB = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id, $b->id]);
        $this->actingAsUser($admin);
        $this->patchJson("/api/v1/users/{$inBoth->id}", ['branch_roles' => [
            ['branch_id' => $a->id, 'role_ids' => [$viewer->id]],
            ['branch_id' => $b->id, 'role_ids' => [$viewer->id]],
        ]])->assertOk()->assertJsonCount(2, 'data.branch_roles');
        $this->patchJson("/api/v1/users/{$roleInB->id}", ['branch_roles' => [['branch_id' => $b->id, 'role_ids' => [$viewer->id]]]])->assertOk();

        $this->actingAsUser($manager);
        $this->getJson("/api/v1/users/{$inBoth->id}")->assertOk()
            ->assertJsonPath('data.branch_ids', [$a->id])
            ->assertJsonCount(1, 'data.branch_roles')
            ->assertJsonPath('data.branch_roles.0.branch_id', $a->id);
        $listed = collect($this->getJson('/api/v1/users?per_page=100')->assertOk()->json('data'))->keyBy('id');
        $this->assertSame([$a->id], $listed[$inBoth->id]['branch_ids']);
        $this->assertSame([], $listed[$roleInB->id]['branch_roles']);
        // Holding the role only in a branch outside the scope is no match either.
        $this->assertSame([$inBoth->id], $this->listedIds('&role_id='.$viewer->id));

        $this->actingAsUser($admin);
        $this->assertEqualsCanonicalizing([$a->id, $b->id], $this->getJson("/api/v1/users/{$inBoth->id}")->assertOk()->json('data.branch_ids'));
        $this->assertEqualsCanonicalizing([$inBoth->id, $roleInB->id], $this->listedIds('&role_id='.$viewer->id));
    }

    public function test_users_outside_the_callers_branches_are_not_found(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $hr = $this->createUserWithRole($org, $this->role($org, 'Branch HR', ['users.view', 'users.manage']), [$a->id]);
        $inB = $this->createUserWithRole($org, SystemRole::Cashier, [$b->id]);
        $adminInB = $this->createUserWithRole($org, SystemRole::OrganizationAdmin, [$b->id]);
        ['admin' => $otherAdmin] = $this->provisionTenant('Other Shop');

        $this->actingAsUser($hr);
        foreach ([$inB, $adminInB, $otherAdmin] as $user) {
            $this->getJson("/api/v1/users/{$user->id}")->assertNotFound()->assertJsonPath('error.code', 'NOT_FOUND');
            // Not found before the escalation guard (which would refuse the admin with a 422).
            $this->patchJson("/api/v1/users/{$user->id}", ['name' => 'Renamed'])->assertNotFound();
            $this->postJson("/api/v1/users/{$user->id}/unlock")->assertNotFound();
            $this->postJson("/api/v1/users/{$user->id}/two-factor/reset")->assertNotFound();
            $this->deleteJson("/api/v1/users/{$user->id}/pin")->assertNotFound();
        }
        $this->assertNotSame('Renamed', $inB->fresh()->name);
        $this->assertNotSame('Renamed', $adminInB->fresh()->name);

        // A more powerful member of the caller's branch is visible, not editable.
        $this->getJson("/api/v1/users/{$admin->id}")->assertOk();
        $this->patchJson("/api/v1/users/{$admin->id}", ['name' => 'Renamed'])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION');
    }

    public function test_saving_a_user_keeps_what_lies_outside_the_callers_branches(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $viewer = $this->role($org, 'User viewer', ['users.view']);
        $hr = $this->createUserWithRole($org, $this->role($org, 'Branch HR', ['users.view', 'users.manage']), [$a->id]);
        $target = $this->createUserWithRole($org, $viewer, [$a->id, $b->id]);
        $this->actingAsUser($admin)->patchJson("/api/v1/users/{$target->id}", ['branch_roles' => [
            ['branch_id' => $a->id, 'role_ids' => [$viewer->id]],
            ['branch_id' => $b->id, 'role_ids' => [$viewer->id]],
        ]])->assertOk();

        // The users form sends back what it shows (branch A only); clearing A's roles sends no entries.
        $this->actingAsUser($hr)->patchJson("/api/v1/users/{$target->id}", [
            'name' => 'Renamed', 'branch_ids' => [$a->id], 'branch_roles' => [],
        ])->assertOk()
            ->assertJsonPath('data.branch_ids', [$a->id])
            ->assertJsonPath('data.branch_roles', []);
        $this->assertDatabaseHas('branch_user', ['user_id' => $target->id, 'branch_id' => $b->id]);
        $this->assertDatabaseHas('branch_role_user', ['user_id' => $target->id, 'branch_id' => $b->id, 'role_id' => $viewer->id]);
        $this->assertDatabaseMissing('branch_role_user', ['user_id' => $target->id, 'branch_id' => $a->id]);
        // Branch B's roles can neither be cleared nor given from here.
        $this->patchJson("/api/v1/users/{$target->id}", ['branch_roles' => [['branch_id' => $b->id, 'role_ids' => []]]])->assertOk();
        $this->patchJson("/api/v1/users/{$target->id}", ['branch_roles' => [['branch_id' => $b->id, 'role_ids' => [$viewer->id]]]])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION')->assertJsonPath('error.details.branch_id', $b->id);
        $this->assertDatabaseHas('branch_role_user', ['user_id' => $target->id, 'branch_id' => $b->id, 'role_id' => $viewer->id]);

        // Leaving branch A keeps branch B, and the user drops out of the caller's sight.
        $this->patchJson("/api/v1/users/{$target->id}", ['branch_ids' => []])->assertOk()->assertJsonPath('data.branch_ids', []);
        $this->assertSame([$b->id], $target->fresh()->assignedBranchIds());
        $this->assertDatabaseHas('branch_role_user', ['user_id' => $target->id, 'branch_id' => $b->id]);
        $this->getJson("/api/v1/users/{$target->id}")->assertNotFound();

        // Branches outside the caller's reach cannot be given: not to others, not on create, not to themself.
        $colleague = $this->createUserWithRole($org, $viewer, [$a->id]);
        $this->patchJson("/api/v1/users/{$colleague->id}", ['branch_ids' => [$a->id, $b->id]])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION')
            ->assertJsonPath('error.details.branch_ids', [$b->id]);
        $this->postJson('/api/v1/users', [
            'name' => 'New', 'email' => 'new@acme.test', 'password' => 'password1',
            'role_ids' => [$viewer->id], 'branch_ids' => [$b->id],
        ])->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION');
        $this->patchJson("/api/v1/users/{$hr->id}", ['branch_ids' => [$a->id, $b->id]])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION');
        $this->assertSame([$a->id], $colleague->fresh()->assignedBranchIds());
        $this->assertSame([$a->id], $hr->fresh()->assignedBranchIds());
        $this->assertDatabaseMissing('users', ['email' => 'new@acme.test']);

        // The admin (every branch) still sees all of it.
        $this->actingAsUser($admin)->getJson("/api/v1/users/{$target->id}")->assertOk()
            ->assertJsonPath('data.name', 'Renamed')
            ->assertJsonPath('data.branch_ids', [$b->id])
            ->assertJsonPath('data.branch_roles.0.branch_id', $b->id);
    }

    public function test_access_to_every_branch_shows_the_whole_organization_and_nothing_more(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $auditor = $this->createUserWithRole($org, $this->role($org, 'User viewer', ['users.view']), [$a->id]);
        $inB = $this->createUserWithRole($org, SystemRole::Cashier, [$b->id]);
        $nowhere = $this->createUserWithRole($org, SystemRole::Accountant);
        ['admin' => $otherAdmin] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($admin)->patchJson("/api/v1/users/{$auditor->id}", [
            'permission_overrides' => [['permission' => 'branches.access_all', 'effect' => 'grant']],
        ])->assertOk();

        $this->actingAsUser($auditor);
        $this->assertEqualsCanonicalizing([$admin->id, $auditor->id, $inB->id, $nowhere->id], $this->listedIds());
        $this->getJson("/api/v1/users/{$inB->id}")->assertOk()->assertJsonPath('data.branch_ids', [$b->id]);
        // Tenant isolation is unchanged.
        $this->getJson("/api/v1/users/{$otherAdmin->id}")->assertNotFound();
    }

    public function test_users_with_branch_roles_see_the_users_of_the_active_branch(): void
    {
        ['org' => $org, 'admin' => $admin, 'a' => $a, 'b' => $b] = $this->twoBranches();
        $supervisor = $this->createUserWithRole($org, $this->role($org, 'User viewer', ['users.view']), [$a->id, $b->id]);
        $stock = $this->role($org, 'Stock viewer', ['inventory.view']);
        $inA = $this->createUserWithRole($org, SystemRole::Cashier, [$a->id]);
        $inB = $this->createUserWithRole($org, SystemRole::Cashier, [$b->id]);
        $this->actingAsUser($admin)->patchJson("/api/v1/users/{$supervisor->id}", [
            'branch_roles' => [['branch_id' => $b->id, 'role_ids' => [$stock->id]]],
        ])->assertOk();

        // AC1: a holder of branch roles works one branch at a time.
        $this->actingAsUser($supervisor)->withHeader('X-Branch-Id', $a->id);
        $this->assertEqualsCanonicalizing([$admin->id, $supervisor->id, $inA->id], $this->listedIds());
        $this->getJson("/api/v1/users/{$inB->id}")->assertNotFound();
        $this->getJson("/api/v1/users/{$supervisor->id}")->assertOk()
            ->assertJsonPath('data.branch_ids', [$a->id])
            ->assertJsonPath('data.branch_roles', []);

        $this->withHeader('X-Branch-Id', $b->id);
        $this->assertEqualsCanonicalizing([$supervisor->id, $inB->id], $this->listedIds());

        // No active branch: org-wide permissions, every assigned branch.
        $this->withHeader('X-Branch-Id', '');
        $this->assertEqualsCanonicalizing([$admin->id, $supervisor->id, $inA->id, $inB->id], $this->listedIds());
    }
}
