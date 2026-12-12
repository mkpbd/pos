<?php

namespace App\Modules\Payments\Tests\Feature;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Payments\Infrastructure\Models\CashRegister;
use App\Modules\Payments\Tests\Concerns\InteractsWithRegisters;
use App\Modules\Pos\Infrastructure\Models\PosApproval;
use App\Modules\Pos\Tests\Concerns\InteractsWithTills;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * REG1: closing a register by note / coin count, blind close, a manager's approval of a large
 * variance, and safe drops.
 */
class RegisterCloseControlsTest extends TestCase
{
    use InteractsWithRegisters, InteractsWithStock, InteractsWithTenancy, InteractsWithTills, RefreshDatabase;

    public function test_a_denomination_count_must_add_up_and_is_kept_with_the_session(): void
    {
        ['organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $session = $this->openSession($cashier, $branch->id, '500');
        $this->actingAsUser($cashier);

        $rows = [['value' => '500', 'count' => 1], ['value' => '100', 'count' => 2], ['value' => '5', 'count' => 0]];
        $this->postJson("/api/v1/register-sessions/{$session->id}/close", ['counted_cash' => '600', 'denominations' => $rows])
            ->assertStatus(422)->assertJsonValidationErrors(['counted_cash'], 'error.details');
        $this->postJson("/api/v1/register-sessions/{$session->id}/close", ['counted_cash' => '700', 'denominations' => [['value' => '0', 'count' => 1]]])
            ->assertStatus(422)->assertJsonValidationErrors(['denominations.0.value'], 'error.details');

        $this->postJson("/api/v1/register-sessions/{$session->id}/close", ['counted_cash' => '700', 'denominations' => $rows])
            ->assertOk()
            ->assertJsonPath('data.counted_cash', '700.00')
            ->assertJsonPath('data.variance', '200.00')
            ->assertJsonPath('data.variance_approved_by', null)
            ->assertJsonPath('data.counted_denominations', [['value' => '500.00', 'count' => 1], ['value' => '100.00', 'count' => 2]]);
    }

    public function test_a_blind_register_hides_the_figures_from_the_cashier_until_the_drawer_is_counted(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $register = $this->register($org->id, $branch->id);

        $this->actingAsUser($admin);
        $this->putJson("/api/v1/cash-registers/{$register->id}", ['blind_close' => true, 'variance_limit' => '50'])
            ->assertOk()->assertJsonPath('data.blind_close', true)->assertJsonPath('data.variance_limit', '50.00');
        $this->putJson("/api/v1/cash-registers/{$register->id}", ['variance_limit' => '-1'])->assertStatus(422)->assertJsonValidationErrors(['variance_limit'], 'error.details');

        $this->actingAsUser($cashier);
        $sessionId = $this->postJson("/api/v1/cash-registers/{$register->id}/sessions", ['opening_float' => '500'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/register-sessions/{$sessionId}/cash-movements", ['direction' => 'in', 'amount' => '100', 'reason' => 'Change'], ['Idempotency-Key' => (string) Str::uuid()])->assertOk();

        // The cashier sees no figures while the session is open; a manager sees everything.
        $this->getJson("/api/v1/register-sessions/{$sessionId}")->assertOk()
            ->assertJsonPath('data.blind', true)
            ->assertJsonPath('data.cash.opening_float', '500.00')
            ->assertJsonPath('data.cash.cash_in', null)
            ->assertJsonPath('data.cash.expected', null)
            ->assertJsonPath('data.by_method', [])
            ->assertJsonPath('data.by_source', [])
            ->assertJsonPath('data.entries', []);
        $this->getJson('/api/v1/register-sessions/current')->assertOk()->assertJsonPath('data.blind', true)->assertJsonPath('data.cash.expected', null);
        $this->actingAsUser($admin);
        $this->getJson("/api/v1/register-sessions/{$sessionId}")->assertOk()
            ->assertJsonPath('data.blind', false)->assertJsonPath('data.cash.cash_in', '100.00')->assertJsonPath('data.cash.expected', '600.00');

        // Once closed the Z report is open to the cashier too.
        $this->actingAsUser($cashier);
        $this->postJson("/api/v1/register-sessions/{$sessionId}/close", ['counted_cash' => '600'])->assertOk()
            ->assertJsonPath('data.blind', false)->assertJsonPath('data.cash.expected', '600.00')->assertJsonPath('data.variance', '0.00');
        $this->getJson("/api/v1/register-sessions/{$sessionId}")->assertOk()->assertJsonPath('data.blind', false)->assertJsonPath('data.cash.cash_in', '100.00');
    }

    public function test_a_variance_beyond_the_limit_needs_a_manager_pin_unless_a_manager_closes(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $store = $this->mainStoreId($org);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $manager = $this->setPin($this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]), '4713');
        $register = $this->register($org->id, $branch->id);
        CashRegister::query()->whereKey($register->id)->update(['variance_limit' => '50.00']);

        $this->actingAsUser($cashier);
        $sessionId = $this->postJson("/api/v1/cash-registers/{$register->id}/sessions", ['opening_float' => '500'])->assertCreated()->json('data.id');

        $this->postJson("/api/v1/register-sessions/{$sessionId}/close", ['counted_cash' => '400'])
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'VARIANCE_APPROVAL_REQUIRED')
            ->assertJsonPath('error.details.variance', '-100.00')
            ->assertJsonPath('error.details.limit', '50.00');
        $this->assertSame('open', DB::table('cash_register_sessions')->where('id', $sessionId)->value('status'));

        // An approval for another session, or another action, does not do.
        $other = $this->openSession($admin, $branch->id);
        $wrongSession = $this->approve($manager, $store, $other->id);
        $this->postJson("/api/v1/register-sessions/{$sessionId}/close", ['counted_cash' => '400', 'approval_id' => $wrongSession])
            ->assertStatus(422)->assertJsonPath('error.code', 'APPROVAL_INVALID');
        $this->postJson('/api/v1/pos/approvals', ['action' => 'register_close', 'approver_id' => $manager->id, 'pin' => '4713', 'store_id' => $store])
            ->assertStatus(422)->assertJsonValidationErrors(['details.session_id'], 'error.details');
        $this->postJson('/api/v1/pos/approvals', ['action' => 'register_close', 'approver_id' => $cashier->id, 'pin' => '4713', 'store_id' => $store, 'details' => ['session_id' => $sessionId]])
            ->assertStatus(422)->assertJsonPath('error.code', 'APPROVER_NOT_ALLOWED');
        $this->getJson("/api/v1/pos/approvers?action=register_close&store_id={$store}")->assertOk()
            ->assertJsonFragment(['id' => $manager->id])->assertJsonMissing(['id' => $cashier->id]);

        $approvalId = $this->approve($manager, $store, $sessionId);
        $this->postJson("/api/v1/register-sessions/{$sessionId}/close", ['counted_cash' => '400', 'approval_id' => $approvalId])
            ->assertOk()
            ->assertJsonPath('data.variance', '-100.00')
            ->assertJsonPath('data.variance_approved_by.id', $manager->id)
            ->assertJsonPath('data.variance_approved_by.name', $manager->name);
        $this->assertDatabaseHas('pos_approvals', ['id' => $approvalId, 'sale_id' => $sessionId]);
        $this->assertNotNull(DB::table('pos_approvals')->where('id', $approvalId)->value('used_at'));
        $this->assertDatabaseHas('cash_register_sessions', ['id' => $sessionId, 'variance_approved_by' => $manager->id]);

        // Within the limit nobody is asked; a manager closing a cashier's drawer never is.
        $within = $this->postJson("/api/v1/cash-registers/{$register->id}/sessions", ['opening_float' => '500'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/register-sessions/{$within}/close", ['counted_cash' => '450'])->assertOk()->assertJsonPath('data.variance', '-50.00')->assertJsonPath('data.variance_approved_by', null);
        $big = $this->postJson("/api/v1/cash-registers/{$register->id}/sessions", ['opening_float' => '500'])->assertCreated()->json('data.id');
        $this->actingAsUser($manager);
        $this->postJson("/api/v1/register-sessions/{$big}/close", ['counted_cash' => '300'])->assertOk()->assertJsonPath('data.variance', '-200.00')->assertJsonPath('data.variance_approved_by', null);
    }

    public function test_safe_drops_are_cash_out_of_their_own_kind(): void
    {
        ['organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $session = $this->openSession($cashier, $branch->id, '500');
        $this->actingAsUser($cashier);

        $this->postJson("/api/v1/register-sessions/{$session->id}/cash-movements", ['direction' => 'in', 'amount' => '100', 'reason' => 'Change', 'kind' => 'safe_drop'], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertStatus(422)->assertJsonValidationErrors(['kind'], 'error.details');
        $this->postJson("/api/v1/register-sessions/{$session->id}/cash-movements", ['direction' => 'out', 'amount' => '200', 'reason' => 'Drop at 3 pm', 'kind' => 'safe_drop'], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertOk()->assertJsonPath('data.cash.safe_drops', '200.00');
        $this->postJson("/api/v1/register-sessions/{$session->id}/cash-movements", ['direction' => 'out', 'amount' => '50', 'reason' => 'Petty cash'], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertOk();
        $this->assertSame(['cash_out', 'safe_drop'], DB::table('payments')->where('cash_register_session_id', $session->id)->orderBy('source_type')->pluck('source_type')->all());

        $this->getJson("/api/v1/register-sessions/{$session->id}")->assertOk()
            ->assertJsonPath('data.cash.cash_out', '250.00')
            ->assertJsonPath('data.cash.safe_drops', '200.00')
            ->assertJsonPath('data.cash.expected', '250.00')
            ->assertJsonFragment(['source_type' => 'safe_drop', 'label' => 'Safe drops', 'in' => '0.00', 'out' => '200.00', 'entries' => 1])
            ->assertJsonFragment(['source_type' => 'cash_out', 'label' => 'Cash out', 'in' => '0.00', 'out' => '50.00', 'entries' => 1]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'register_session.safe_drop']);
    }

    /**
     * AC0: closing a register with a large variance works for an operator who may not sell —
     * they may ask a manager's PIN approval for that, and only for that.
     */
    public function test_a_register_operator_without_pos_sell_can_get_the_close_approval(): void
    {
        ['organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $manager = $this->setPin($this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]), '4713');
        $role = $this->inTenant($org, function () {
            $role = Role::query()->create(['name' => 'Drawer operator']);
            $role->permissions()->sync(['cash_registers.operate']);

            return $role;
        });
        $operator = $this->createUserWithRole($org, $role, [$branch->id]);
        $register = $this->register($org->id, $branch->id);
        CashRegister::query()->whereKey($register->id)->update(['variance_limit' => '50.00']);

        $this->actingAsUser($operator);
        $session = $this->postJson("/api/v1/cash-registers/{$register->id}/sessions", ['opening_float' => '500'])->assertCreated()->json('data');
        $store = $session['approval_store_id'];
        $this->assertContains($store, collect(app(BranchDirectory::class)->activeStores($org->id))->where('branch_id', $branch->id)->pluck('id')->all());
        $this->postJson("/api/v1/register-sessions/{$session['id']}/close", ['counted_cash' => '400'])
            ->assertStatus(422)->assertJsonPath('error.code', 'VARIANCE_APPROVAL_REQUIRED');

        // Other till approvals still need pos.sell.
        $this->getJson("/api/v1/pos/approvers?action=discount&store_id={$store}")->assertForbidden();
        $this->postJson('/api/v1/pos/approvals', ['action' => 'no_sale', 'approver_id' => $manager->id, 'pin' => '4713', 'store_id' => $store])->assertForbidden();
        $this->getJson("/api/v1/pos/approvers?action=register_close&store_id={$store}")->assertOk()->assertJsonFragment(['id' => $manager->id]);
        $approvalId = $this->approve($manager, $store, $session['id']);
        $this->postJson("/api/v1/register-sessions/{$session['id']}/close", ['counted_cash' => '400', 'approval_id' => $approvalId])->assertOk()
            ->assertJsonPath('data.variance_approved_by.id', $manager->id)
            ->assertJsonPath('data.approval_store_id', null);

        // Neither selling nor operating a register: no approvals at all.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::OnlineStoreManager, [$branch->id]));
        $this->getJson("/api/v1/pos/approvers?action=register_close&store_id={$store}")->assertForbidden();
        $this->postJson('/api/v1/pos/approvals', ['action' => 'register_close', 'approver_id' => $manager->id, 'pin' => '4713', 'store_id' => $store, 'details' => ['session_id' => $session['id']]])
            ->assertForbidden();
    }

    /**
     * AC0: the daily sales summary's totals per payment method would reveal the cash a blind
     * register's drawer should hold, so viewers who get blind closes do not see them.
     */
    public function test_the_sales_summary_keeps_totals_per_method_from_viewers_who_close_blind(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $north = $this->createBranch($org, 'NORTH');
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]);
        $register = $this->register($org->id, $branch->id);
        CashRegister::query()->whereKey($this->register($org->id, $north->id)->id)->update(['blind_close' => true]);

        // A blind register of a branch the cashier cannot access does not matter.
        $this->actingAsUser($cashier)->getJson('/api/v1/sales/summary')->assertOk()
            ->assertJsonPath('data.blind', false)->assertJsonFragment(['method' => 'cash']);

        CashRegister::query()->whereKey($register->id)->update(['blind_close' => true]);
        $this->getJson('/api/v1/sales/summary')->assertOk()
            ->assertJsonPath('data.blind', true)
            ->assertJsonPath('data.payments', [])
            ->assertJsonPath('data.wallets', [])
            ->assertJsonPath('data.sales_count', 0);
        $this->getJson("/api/v1/sales/summary?branch_id={$branch->id}")->assertOk()->assertJsonPath('data.blind', true)->assertJsonPath('data.payments', []);

        // Viewers of every register's figures keep them.
        foreach ([$admin, $accountant] as $viewer) {
            $this->actingAsUser($viewer)->getJson('/api/v1/sales/summary')->assertOk()
                ->assertJsonPath('data.blind', false)->assertJsonFragment(['method' => 'cash']);
        }
    }

    /**
     * AC0: a close approval comes from the session's branch — a manager of another branch cannot
     * approve closing this drawer, not even for a cashier who works in both branches.
     */
    public function test_a_close_approval_must_be_given_in_the_sessions_branch(): void
    {
        ['organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $north = $this->createBranch($org, 'NORTH');
        $stores = collect(app(BranchDirectory::class)->activeStores($org->id));
        $store = $stores->firstWhere('branch_id', $branch->id)['id'];
        $northStore = $stores->firstWhere('branch_id', $north->id)['id'];
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id, $north->id]);
        $manager = $this->setPin($this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]), '4713');
        $northManager = $this->setPin($this->createUserWithRole($org, SystemRole::BranchManager, [$north->id]), '4713');
        $register = $this->register($org->id, $branch->id);
        CashRegister::query()->whereKey($register->id)->update(['variance_limit' => '50.00']);

        $this->actingAsUser($cashier);
        $sessionId = $this->postJson("/api/v1/cash-registers/{$register->id}/sessions", ['opening_float' => '500'])->assertCreated()->json('data.id');

        // Asked at the other branch's store, of its manager: refused like an unknown session.
        $this->postJson('/api/v1/pos/approvals', ['action' => 'register_close', 'approver_id' => $northManager->id, 'pin' => '4713', 'store_id' => $northStore, 'details' => ['session_id' => $sessionId]])
            ->assertStatus(422)->assertJsonValidationErrors(['details.session_id'], 'error.details');
        $this->assertSame(0, DB::table('pos_approvals')->count());

        // Closing does not take an approval given at another branch's store either.
        $foreign = $this->inTenant($org, fn () => PosApproval::query()->create([
            'store_id' => $northStore, 'action' => 'register_close', 'approver_id' => $northManager->id, 'requester_id' => $cashier->id,
            'details' => ['session_id' => $sessionId], 'expires_at' => now()->addMinutes(10), 'created_at' => now(),
        ])->id);
        $this->postJson("/api/v1/register-sessions/{$sessionId}/close", ['counted_cash' => '400', 'approval_id' => $foreign])
            ->assertStatus(422)->assertJsonPath('error.code', 'APPROVAL_INVALID');
        $this->assertSame('open', DB::table('cash_register_sessions')->where('id', $sessionId)->value('status'));
        $this->assertNull(DB::table('pos_approvals')->where('id', $foreign)->value('used_at'));

        // The session's own branch: approved and closed.
        $approvalId = $this->approve($manager, $store, $sessionId);
        $this->postJson("/api/v1/register-sessions/{$sessionId}/close", ['counted_cash' => '400', 'approval_id' => $approvalId])
            ->assertOk()->assertJsonPath('data.variance_approved_by.id', $manager->id);
    }

    /** A manager's PIN approval of closing the session with a large variance, requested by the acting cashier. */
    private function approve(User $manager, string $store, string $sessionId): string
    {
        return $this->postJson('/api/v1/pos/approvals', [
            'action' => 'register_close', 'approver_id' => $manager->id, 'pin' => '4713', 'store_id' => $store, 'details' => ['session_id' => $sessionId],
        ])->assertCreated()->assertJsonPath('data.action', 'register_close')->json('data.id');
    }
}
