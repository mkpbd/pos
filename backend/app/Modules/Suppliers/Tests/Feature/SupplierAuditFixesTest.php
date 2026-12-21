<?php

namespace App\Modules\Suppliers\Tests\Feature;

use App\Modules\Purchasing\Tests\Concerns\BuildsSupplierBills;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Suppliers\Application\Actions\SaveSupplier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Module audit 2 (docs/audit/modules/suppliers-audit.md): SU-01 – SU-05.
 */
class SupplierAuditFixesTest extends TestCase
{
    use BuildsSupplierBills, InteractsWithTenancy, RefreshDatabase;

    public function test_opening_balance_is_locked_while_money_is_applied_to_it(): void
    {
        ['admin' => $admin, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $today = now()->toDateString();

        // Owed 1000 at the start, then paid in full (auto-applied to the opening balance).
        $owed = $this->postJson('/api/v1/suppliers', ['name' => 'Owed Co', 'opening_balance' => '1000'])->json('data.id');
        $this->pay($owed, $branch->id, '1000', $today, ['auto_allocate' => true])->assertCreated();

        $this->patchJson("/api/v1/suppliers/{$owed}", ['opening_balance' => '400'])
            ->assertStatus(422)->assertJsonPath('error.details.opening_balance.0', SaveSupplier::OPENING_APPLIED);
        $this->patchJson("/api/v1/suppliers/{$owed}", ['opening_balance' => '-300'])->assertStatus(422);
        // The same amount (any spelling) and other fields still save.
        $this->patchJson("/api/v1/suppliers/{$owed}", ['opening_balance' => '1000.00', 'phone' => '01711111111'])
            ->assertOk()->assertJsonPath('data.phone', '01711111111')->assertJsonPath('data.opening_balance', '1000.00');

        // Unapplied: the amount may change again, and nothing points at the old amount.
        $allocation = $this->getJson("/api/v1/purchasing/suppliers/{$owed}/allocations")->json('data.credits.0.allocations.0.id');
        $this->deleteJson("/api/v1/purchasing/supplier-allocations/{$allocation}")->assertSuccessful();
        $this->patchJson("/api/v1/suppliers/{$owed}", ['opening_balance' => '400'])->assertOk()->assertJsonPath('data.opening_balance', '400.00');

        // An opening advance (the supplier owed us) that a refund was settled from is locked too.
        $advance = $this->postJson('/api/v1/suppliers', ['name' => 'Advance Co', 'opening_balance' => '-500'])->json('data.id');
        $this->supplierRefund($advance, $branch->id, '200', $today)->assertCreated();
        $this->assertDatabaseHas('supplier_allocations', ['supplier_id' => $advance, 'credit_type' => 'opening_balance']);
        $this->patchJson("/api/v1/suppliers/{$advance}", ['opening_balance' => '-100'])
            ->assertStatus(422)->assertJsonPath('error.details.opening_balance.0', SaveSupplier::OPENING_APPLIED);

        // Nothing applied: free to change.
        $fresh = $this->postJson('/api/v1/suppliers', ['name' => 'Fresh Co', 'opening_balance' => '700'])->json('data.id');
        $this->patchJson("/api/v1/suppliers/{$fresh}", ['opening_balance' => '-50'])->assertOk()->assertJsonPath('data.opening_balance', '-50.00');
    }

    public function test_archived_supplier_page_is_readable_and_paying_it_says_why_not(): void
    {
        ['admin' => $admin, 'branch' => $branch] = $this->provisionTenant();
        ['admin' => $rival] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $id = $this->postJson('/api/v1/suppliers', ['name' => 'Old Co', 'opening_balance' => '500'])->json('data.id');
        $this->deleteJson("/api/v1/suppliers/{$id}")->assertNoContent();

        $this->getJson("/api/v1/suppliers/{$id}")->assertOk()->assertJsonPath('data.name', 'Old Co')->assertJsonPath('data.archived_at', fn ($v) => $v !== null);
        $this->patchJson("/api/v1/suppliers/{$id}", ['name' => 'Renamed'])->assertNotFound();

        $this->pay($id, $branch->id, '500', now()->toDateString())
            ->assertStatus(422)->assertJsonPath('error.details.supplier_id.0', 'The selected supplier is archived. Restore it first.');
        $this->postJson("/api/v1/suppliers/{$id}/restore")->assertOk();
        $this->pay($id, $branch->id, '500', now()->toDateString())->assertCreated();

        $this->actingAsUser($rival)->getJson("/api/v1/suppliers/{$id}")->assertNotFound();
    }

    public function test_code_cannot_be_cleared_and_restore_explains_a_reused_code(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);

        $id = $this->postJson('/api/v1/suppliers', ['name' => 'Old Co', 'code' => 'old'])->assertCreated()->json('data.id');
        $this->patchJson("/api/v1/suppliers/{$id}", ['code' => null])->assertStatus(422)->assertJsonValidationErrors(['code'], 'error.details');
        $this->patchJson("/api/v1/suppliers/{$id}", ['code' => '  '])->assertStatus(422)->assertJsonValidationErrors(['code'], 'error.details');
        $this->postJson('/api/v1/suppliers', ['name' => 'Generated', 'code' => null])->assertCreated()->assertJsonPath('data.code', 'SUP-0001');

        $this->deleteJson("/api/v1/suppliers/{$id}")->assertNoContent();
        $this->postJson('/api/v1/suppliers', ['name' => 'New Co', 'code' => 'OLD'])->assertCreated();
        $this->postJson("/api/v1/suppliers/{$id}/restore")->assertStatus(422)
            ->assertJsonPath('error.details.code.0', 'Code OLD is now used by New Co. Change one of the codes, then restore.');
        $this->assertSoftDeleted('suppliers', ['id' => $id]);

        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin->fresh())->postJson("/api/v1/suppliers/{$id}/restore")
            ->assertJsonPath('error.details.code.0', 'কোড OLD এখন New Co ব্যবহার করছে। একটি কোড বদলে তারপর ফিরিয়ে আনুন।');
    }
}
