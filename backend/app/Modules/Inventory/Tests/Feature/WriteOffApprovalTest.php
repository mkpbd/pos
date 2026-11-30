<?php

namespace App\Modules\Inventory\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * SC6 §2: write-offs above the approval limit wait for a manager; nothing posts until approved.
 */
class WriteOffApprovalTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    /**
     * Acme with 1000 juice at 40.00 in the main store; a Branch Manager of the main branch.
     *
     * @return array<string, mixed>
     */
    private function world(): array
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $store = $this->mainStoreId($org);
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]);
        $this->actingAsUser($admin)->adjust($store, 'opening', ['variant_id' => $juice->id, 'quantity' => '1000', 'unit_cost' => '40']);

        return compact('admin', 'org', 'branch', 'juice', 'store', 'manager');
    }

    private function onHand(string $variantId, string $store): string
    {
        return $this->stockRow($variantId, $store)['quantity'] ?? '0.000';
    }

    private function movements(string $adjustmentId): int
    {
        return DB::table('stock_movements')->where('reference_type', 'stock_adjustment')->where('reference_id', $adjustmentId)->count();
    }

    public function test_under_the_limit_posts_at_once_and_over_it_waits_until_approved(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'juice' => $juice, 'store' => $store, 'manager' => $manager] = $this->world();

        // 125 × 40 = 5000.00: at the limit, posted as today.
        $small = $this->adjust($store, 'damage', ['variant_id' => $juice->id, 'quantity' => '-125'])->assertJsonPath('data.status', 'posted')->json('data');
        $this->assertSame('875.000', $this->onHand($juice->id, $store));
        $this->assertSame(['dr inventory_adjustments 5000.00', 'cr inventory 5000.00'], $this->journalLines('stock_adjustment', $small['id'], branchId: $branch->id));

        // 126 × 40 = 5040.00: above it — saved, nothing posted.
        $big = $this->adjust($store, 'expiry', ['variant_id' => $juice->id, 'quantity' => '-126'])
            ->assertJsonPath('data.status', 'pending_approval')
            ->assertJsonPath('data.value', '5040.00')
            ->assertJsonPath('data.lines.0.quantity', '-126.000')
            ->json('data');
        $this->assertSame('875.000', $this->onHand($juice->id, $store));
        $this->assertSame(0, $this->movements($big['id']));
        $this->assertSame(0, $this->journalCount('stock_adjustment', $big['id']));
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(0, $this->journalCount('stock_adjustment', $big['id']), 'the catch-up skips pending write-offs');
        $this->assertTrue(AuditLog::query()->withoutGlobalScopes()->where('action', 'stock_adjustment.submitted')->where('subject_id', $big['id'])->exists());

        // List: status filter and the pending count.
        $this->getJson('/api/v1/inventory/adjustments?status=pending_approval')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $big['id'])->assertJsonPath('data.0.status', 'pending_approval')
            ->assertJsonPath('meta.pending_count', 1);
        $this->getJson('/api/v1/inventory/adjustments?status=posted')->assertJsonCount(2, 'data');
        $this->getJson('/api/v1/inventory/adjustments?status=nope')->assertStatus(422);

        // The creator cannot approve their own write-off.
        $this->postJson("/api/v1/inventory/adjustments/{$big['id']}/approve")->assertStatus(422)->assertJsonPath('error.code', 'SELF_APPROVAL');

        // The manager approves: posted at the current average cost, journal queued, once.
        $this->actingAsUser($manager)->postJson("/api/v1/inventory/adjustments/{$big['id']}/approve")->assertOk()
            ->assertJsonPath('data.status', 'posted')
            ->assertJsonPath('data.approved_by', $manager->id)
            ->assertJsonPath('data.lines.0.unit_cost', '40.0000');
        $this->assertSame('749.000', $this->onHand($juice->id, $store));
        $this->assertSame(['dr inventory_adjustments 5040.00', 'cr inventory 5040.00'], $this->journalLines('stock_adjustment', $big['id'], branchId: $branch->id));
        $this->postJson("/api/v1/inventory/adjustments/{$big['id']}/approve")->assertOk()->assertJsonPath('data.status', 'posted');
        $this->postJson("/api/v1/inventory/adjustments/{$big['id']}/reject", ['reason' => 'Late'])->assertStatus(422)->assertJsonPath('error.code', 'ADJUSTMENT_NOT_PENDING');
        $this->assertSame('749.000', $this->onHand($juice->id, $store));
        $this->assertSame(1, $this->movements($big['id']));
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(1, $this->journalCount('stock_adjustment', $big['id']));
        $this->assertTrue(AuditLog::query()->withoutGlobalScopes()->where('action', 'stock_adjustment.approved')->where('subject_id', $big['id'])->where('user_id', $manager->id)->exists());
        $this->actingAsUser($admin)->getJson('/api/v1/inventory/adjustments')->assertJsonPath('meta.pending_count', 0);
    }

    public function test_reject_and_the_stock_is_rechecked_at_approval(): void
    {
        ['admin' => $admin, 'juice' => $juice, 'store' => $store, 'manager' => $manager] = $this->world();

        $rejected = $this->adjust($store, 'theft', ['variant_id' => $juice->id, 'quantity' => '-200'])->assertJsonPath('data.status', 'pending_approval')->json('data.id');
        $this->actingAsUser($manager)->postJson("/api/v1/inventory/adjustments/{$rejected}/reject")->assertStatus(422)->assertJsonValidationErrorFor('reason', 'error.details');
        $this->postJson("/api/v1/inventory/adjustments/{$rejected}/reject", ['reason' => 'Found it in the back room'])->assertOk()
            ->assertJsonPath('data.status', 'rejected')
            ->assertJsonPath('data.rejected_by', $manager->id)
            ->assertJsonPath('data.rejection_reason', 'Found it in the back room');
        $this->postJson("/api/v1/inventory/adjustments/{$rejected}/reject", ['reason' => 'Again'])->assertOk()->assertJsonPath('data.rejection_reason', 'Found it in the back room');
        $this->postJson("/api/v1/inventory/adjustments/{$rejected}/approve")->assertStatus(422)->assertJsonPath('error.code', 'ADJUSTMENT_NOT_PENDING');
        $this->assertSame('1000.000', $this->onHand($juice->id, $store));
        $this->assertSame(0, $this->movements($rejected));
        $this->assertSame(0, $this->journalCount('stock_adjustment', $rejected));

        // Saved while 1000 were on hand; 700 sold / corrected away before the approval.
        $pending = $this->actingAsUser($admin)->adjust($store, 'damage', ['variant_id' => $juice->id, 'quantity' => '-900'])->assertJsonPath('data.status', 'pending_approval')->json('data.id');
        $this->adjust($store, 'correction', ['variant_id' => $juice->id, 'quantity' => '-700'])->assertJsonPath('data.status', 'posted');
        $this->actingAsUser($manager)->postJson("/api/v1/inventory/adjustments/{$pending}/approve")->assertStatus(422)->assertJsonPath('error.code', 'INSUFFICIENT_STOCK');
        $this->assertSame('300.000', $this->onHand($juice->id, $store));
        $this->getJson("/api/v1/inventory/adjustments/{$pending}")->assertJsonPath('data.status', 'pending_approval');
        $this->assertSame(0, $this->movements($pending));
    }

    public function test_limit_zero_sends_every_write_off_for_approval_and_only_approvers_change_the_limit(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'juice' => $juice, 'store' => $store] = $this->world();
        $stock = $this->createUserWithRole($org, SystemRole::InventoryManager, [$branch->id]);

        $this->getJson('/api/v1/inventory/replenishment-settings')->assertJsonPath('data.write_off_approval_limit', '5000.00');
        $this->actingAsUser($stock)->patchJson('/api/v1/inventory/replenishment-settings', ['write_off_approval_limit' => '0'])->assertForbidden();
        $this->patchJson('/api/v1/inventory/replenishment-settings', ['coverage_days' => 20])->assertOk()->assertJsonPath('data.write_off_approval_limit', '5000.00');
        $this->actingAsUser($admin)->patchJson('/api/v1/inventory/replenishment-settings', ['write_off_approval_limit' => '-1'])->assertStatus(422);
        $this->patchJson('/api/v1/inventory/replenishment-settings', ['write_off_approval_limit' => '0'])->assertOk()->assertJsonPath('data.write_off_approval_limit', '0.00');

        $this->actingAsUser($stock);
        $this->adjust($store, 'damage', ['variant_id' => $juice->id, 'quantity' => '-1'])->assertJsonPath('data.status', 'pending_approval');
        // Increases and other reasons post at once as today.
        $this->adjust($store, 'correction', ['variant_id' => $juice->id, 'quantity' => '-1'])->assertJsonPath('data.status', 'posted');
        $this->adjust($store, 'correction', ['variant_id' => $juice->id, 'quantity' => '2', 'unit_cost' => '40'])->assertJsonPath('data.status', 'posted');
        $this->assertSame('1001.000', $this->onHand($juice->id, $store));
    }

    public function test_permissions_inbox_and_tenant_isolation(): void
    {
        ['admin' => $admin, 'org' => $org, 'branch' => $branch, 'juice' => $juice, 'store' => $store, 'manager' => $manager] = $this->world();
        $stock = $this->createUserWithRole($org, SystemRole::InventoryManager, [$branch->id]);
        $north = $this->createBranch($org, 'NORTH');
        $northManager = $this->createUserWithRole($org, SystemRole::BranchManager, [$north->id]);
        ['admin' => $stranger] = $this->provisionTenant('Rival');

        $id = $this->actingAsUser($stock)->adjust($store, 'expiry', ['variant_id' => $juice->id, 'quantity' => '-300'])->assertJsonPath('data.status', 'pending_approval')->json('data.id');
        $this->postJson("/api/v1/inventory/adjustments/{$id}/approve")->assertForbidden();
        $this->postJson("/api/v1/inventory/adjustments/{$id}/reject", ['reason' => 'x'])->assertForbidden();
        $this->actingAsUser($northManager)->postJson("/api/v1/inventory/adjustments/{$id}/approve")->assertNotFound();
        $this->actingAsUser($stranger)->postJson("/api/v1/inventory/adjustments/{$id}/approve")->assertNotFound();
        $this->getJson('/api/v1/inventory/adjustments')->assertJsonPath('meta.pending_count', 0);

        // The approvals inbox lists it for approvers who did not enter it.
        $inbox = fn (User $user) => $this->actingAsUser($user)->getJson('/api/v1/purchasing/approvals')->assertOk();
        $row = $inbox($manager)->assertJsonPath('meta.counts.write_off', 1)->json('data.0');
        $this->assertSame(['write_off', $id, 'pending_approval', '12000.00', 'inventory.approve_write_off', $stock->id, '/inventory/adjustments/'.$id],
            [$row['kind'], $row['id'], $row['status'], $row['amount'], $row['approver_permission'], $row['requested_by']['id'], $row['link']]);
        $this->getJson('/api/v1/purchasing/approvals?kind=write_off')->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/purchasing/approvals?kind=requisition')->assertJsonCount(0, 'data');
        $inbox($northManager)->assertJsonCount(0, 'data');
        $inbox($admin)->assertJsonPath('meta.counts.write_off', 1);
        $this->actingAsUser($stock)->getJson('/api/v1/purchasing/approvals')->assertForbidden();

        $this->actingAsUser($admin)->postJson("/api/v1/inventory/adjustments/{$id}/approve")->assertOk()->assertJsonPath('data.status', 'posted');
        $inbox($manager)->assertJsonPath('meta.counts.write_off', 0);
    }

    public function test_the_daily_alert_reminds_approvers_of_write_offs_waiting_over_a_day(): void
    {
        ['admin' => $admin, 'org' => $org, 'juice' => $juice, 'store' => $store, 'manager' => $manager] = $this->world();
        $alerts = fn (User $user) => collect($this->actingAsUser($user)->getJson('/api/v1/notifications')->json('data'))->where('type', 'inventory.write_offs_pending')->values();

        $this->travelTo(CarbonImmutable::parse('2026-11-19 04:00:00', 'UTC'));
        $id = $this->actingAsUser($admin)->adjust($store, 'damage', ['variant_id' => $juice->id, 'quantity' => '-200'])->json('data.id');
        $this->artisan('inventory:pending-write-offs --any-hour')->expectsOutputToContain('Sent 0 pending write-off alert(s).')->assertSuccessful();

        $this->travelTo(CarbonImmutable::parse('2026-11-20 01:30:00', 'UTC')); // 07:30 in Dhaka
        $this->artisan('inventory:pending-write-offs')->expectsOutputToContain('Sent 0 pending write-off alert(s).')->assertSuccessful();
        $this->travelTo(CarbonImmutable::parse('2026-11-20 05:00:00', 'UTC'));
        $this->artisan('inventory:pending-write-offs')->expectsOutputToContain('Sent 1 pending write-off alert(s).')->assertSuccessful();
        $this->artisan('inventory:pending-write-offs')->expectsOutputToContain('Sent 0 pending write-off alert(s).')->assertSuccessful();

        $alert = $alerts($manager)->sole()['data'];
        $this->assertSame(1, $alert['count']);
        $this->assertSame($id, $alert['items'][0]['id']);
        $this->assertSame('/inventory/adjustments?status=pending_approval', $alert['link']);
        $this->assertCount(0, $alerts($admin), 'not for the one who entered it');

        // Off: nothing the next day.
        $this->actingAsUser($admin)->patchJson('/api/v1/settings/alerts', ['write_offs_pending' => false])->assertOk();
        $this->travelTo(CarbonImmutable::parse('2026-11-21 05:00:00', 'UTC'));
        $this->artisan('inventory:pending-write-offs')->expectsOutputToContain('Sent 0 pending write-off alert(s).')->assertSuccessful();
    }
}
