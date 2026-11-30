<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * SC8 §2: approval limits per branch override the organization's for that branch's purchase
 * orders and requisitions; other branches keep the organization's; deleting reverts.
 */
class BranchApprovalLimitsTest extends TestCase
{
    use BuildsProcurement, RefreshDatabase;

    public function test_branch_limits_apply_to_orders_and_requisitions_of_that_branch_only(): void
    {
        ['admin' => $admin, 'org' => $org, 'store' => $mainStore, 'variant' => $juice] = $this->procurementWorld();
        $north = $this->createBranch($org, 'NORTH');
        $northStore = $north->stores()->firstOrFail()->id;
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);

        $this->putJson("/api/v1/purchasing/approval-settings/branches/{$north->id}", ['auto_approve_limit' => '50000', 'manager_limit' => '200000'])
            ->assertOk()
            ->assertJsonPath('data.auto_approve_limit', '10000.00')
            ->assertJsonPath('data.branch_limits.0.branch_id', $north->id)
            ->assertJsonPath('data.branch_limits.0.branch_name', 'Branch NORTH')
            ->assertJsonPath('data.branch_limits.0.auto_approve_limit', '50000.00')
            ->assertJsonPath('data.branch_limits.0.manager_limit', '200000.00');
        $this->assertTrue(AuditLog::query()->withoutGlobalScopes()->where('action', 'purchase_approval_settings.branch_updated')->exists());

        // Purchase orders: 20 000 is auto-approved in NORTH, needs a manager at MAIN; 150 000 needs a manager in NORTH, high at MAIN.
        $line = fn (string $qty) => [['variant_id' => $juice->id, 'quantity' => $qty, 'unit_cost' => '10']];
        $northOrder = $this->draftOrder($pran->id, $northStore, $line('2000'));
        $this->assertFalse($northOrder['submit_requires_approval']);
        $mainOrder = $this->draftOrder($pran->id, $mainStore, $line('2000'));
        $this->assertSame('manager', $mainOrder['submit_approval_level']);
        $this->assertSame('manager', $this->draftOrder($pran->id, $northStore, $line('15000'))['submit_approval_level']);
        $this->assertSame('high', $this->draftOrder($pran->id, $mainStore, $line('15000'))['submit_approval_level']);
        $this->transition("orders/{$northOrder['id']}/submit")->assertOk()->assertJsonPath('data.status', 'ordered');

        // Requisitions decide their level at submission by their branch.
        $northRequisition = $this->submittedRequisition($northStore, $juice->id, '2000', '10');
        $this->assertSame(['none', 'approved'], [$northRequisition['approval_level'], $northRequisition['status']]);
        $this->assertSame('manager', $this->submittedRequisition($mainStore, $juice->id, '2000', '10')['approval_level']);

        // Updating keeps one row per branch.
        $this->putJson("/api/v1/purchasing/approval-settings/branches/{$north->id}", ['auto_approve_limit' => '30000', 'manager_limit' => '200000'])
            ->assertOk()->assertJsonCount(1, 'data.branch_limits')->assertJsonPath('data.branch_limits.0.auto_approve_limit', '30000.00');

        // Delete returns NORTH to the organization's limits.
        $this->deleteJson("/api/v1/purchasing/approval-settings/branches/{$north->id}")->assertOk()->assertJsonCount(0, 'data.branch_limits');
        $this->assertTrue(AuditLog::query()->withoutGlobalScopes()->where('action', 'purchase_approval_settings.branch_reset')->exists());
        $this->assertSame('manager', $this->draftOrder($pran->id, $northStore, $line('2000'))['submit_approval_level']);
        $this->assertSame('manager', $this->submittedRequisition($northStore, $juice->id, '2000', '10')['approval_level']);
        $this->deleteJson("/api/v1/purchasing/approval-settings/branches/{$north->id}")->assertOk(); // nothing to reset
    }

    public function test_validation_permissions_and_tenant_isolation(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $main] = $this->procurementWorld();
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$main->id]);
        ['admin' => $otherAdmin, 'branch' => $otherBranch] = $this->procurementWorld('Other Retail');
        $url = "/api/v1/purchasing/approval-settings/branches/{$main->id}";

        $this->actingAsUser($admin);
        $this->putJson($url, ['auto_approve_limit' => '500', 'manager_limit' => '100'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['auto_approve_limit']]]);
        $this->putJson($url, ['auto_approve_limit' => '-1', 'manager_limit' => '100'])->assertStatus(422);
        $this->putJson($url, ['auto_approve_limit' => '1.234', 'manager_limit' => '100'])->assertStatus(422);
        $this->putJson($url, ['manager_limit' => '100'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['auto_approve_limit']]]);
        $this->putJson('/api/v1/purchasing/approval-settings/branches/'.Str::uuid(), ['auto_approve_limit' => '1', 'manager_limit' => '2'])->assertNotFound();
        // Another organization's branch is not found.
        $this->putJson("/api/v1/purchasing/approval-settings/branches/{$otherBranch->id}", ['auto_approve_limit' => '1', 'manager_limit' => '2'])->assertNotFound();
        $this->deleteJson("/api/v1/purchasing/approval-settings/branches/{$otherBranch->id}")->assertNotFound();
        $this->putJson($url, ['auto_approve_limit' => '100', 'manager_limit' => '100'])->assertOk();

        // purchases.settings only: branch managers read but do not change.
        $this->actingAsUser($manager);
        $this->getJson('/api/v1/purchasing/approval-settings')->assertOk()->assertJsonPath('data.branch_limits.0.branch_id', $main->id);
        $this->putJson($url, ['auto_approve_limit' => '1', 'manager_limit' => '2'])->assertForbidden();
        $this->deleteJson($url)->assertForbidden();

        // The other organization sees none of it.
        $this->actingAsUser($otherAdmin);
        $this->getJson('/api/v1/purchasing/approval-settings')->assertOk()->assertJsonCount(0, 'data.branch_limits');
        $this->deleteJson($url)->assertNotFound();
        $this->actingAsUser($admin)->getJson('/api/v1/purchasing/approval-settings')->assertJsonPath('data.branch_limits.0.auto_approve_limit', '100.00');
    }
}
