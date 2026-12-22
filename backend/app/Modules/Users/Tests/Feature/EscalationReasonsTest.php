<?php

namespace App\Modules\Users\Tests\Feature;

use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Application\Actions\SaveRole;
use App\Modules\Users\Application\Services\PrivilegeEscalationGuard;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Module audit 16, AP-02: every PRIVILEGE_ESCALATION refusal names its rule in `details.reason`,
 * so the app can show the right reason in Bangla too. Code, status and English message unchanged.
 */
class EscalationReasonsTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    /**
     * @param  list<string>  $permissions
     */
    private function role(Organization $org, string $name, array $permissions): Role
    {
        return $this->inTenant($org, fn () => app(SaveRole::class)(null, ['name' => $name, 'permissions' => $permissions]));
    }

    public function test_each_refusal_names_its_rule(): void
    {
        ['organization' => $org, 'branch' => $a] = $this->provisionTenant();
        $b = $this->createBranch($org, 'B2');
        $hrRole = $this->role($org, 'HR', ['users.view', 'users.manage', 'branches.view']);
        $viewer = $this->role($org, 'User viewer', ['users.view']);
        $rolesViewer = $this->role($org, 'Roles viewer', ['roles.view']);
        $hr = $this->createUserWithRole($org, $hrRole, [$a->id]);
        $target = $this->createUserWithRole($org, $viewer, [$a->id]);
        $this->actingAsUser($hr);

        // A permission the actor lacks.
        $this->patchJson("/api/v1/users/{$target->id}", ['role_ids' => [$rolesViewer->id]])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION')
            ->assertJsonPath('error.message', 'You cannot grant permissions you do not have yourself.')
            ->assertJsonPath('error.details.reason', 'permissions')
            ->assertJsonPath('error.details.permissions', ['roles.view']);

        // A branch outside the actor's.
        $this->postJson('/api/v1/users', ['name' => 'New', 'email' => 'new@acme.test', 'password' => 'password1', 'role_ids' => [$viewer->id], 'branch_ids' => [$b->id]])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION')
            ->assertJsonPath('error.message', 'You cannot assign branches you cannot access.')
            ->assertJsonPath('error.details.reason', 'branches')
            ->assertJsonPath('error.details.branch_ids', [$b->id]);

        // A role in a branch outside the actor's.
        $this->patchJson("/api/v1/users/{$target->id}", ['branch_roles' => [['branch_id' => $b->id, 'role_ids' => [$viewer->id]]]])
            ->assertStatus(422)->assertJsonPath('error.code', 'PRIVILEGE_ESCALATION')
            ->assertJsonPath('error.message', 'You cannot assign roles in a branch you cannot access.')
            ->assertJsonPath('error.details.reason', 'branch_roles')
            ->assertJsonPath('error.details.branch_id', $b->id);
        $this->assertDatabaseMissing('users', ['email' => 'new@acme.test']);

        // A platform administrator (never in a tenant's list, so checked on the guard).
        $platform = (new User)->forceFill(['is_platform_admin' => true]);
        try {
            $this->inTenant($org, fn () => app(PrivilegeEscalationGuard::class)->assertCanManageUser($hr, $platform));
            $this->fail('A platform administrator was manageable.');
        } catch (BusinessRuleViolation $e) {
            $this->assertSame(['PRIVILEGE_ESCALATION', 'platform_admin'], [$e->errorCode, $e->details['reason'] ?? null]);
        }
    }

    public function test_send_test_sms_before_setup_says_it_is_not_configured(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);

        $this->postJson('/api/v1/sms/test', ['phone' => '01711112222'])
            ->assertStatus(422)->assertJsonPath('error.code', 'SMS_UNAVAILABLE')
            ->assertJsonPath('error.message', 'Switch SMS on and finish the gateway settings first.')
            ->assertJsonPath('error.details.reason', 'not_configured');
    }
}
