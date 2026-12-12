<?php

namespace App\Modules\Sales\Tests\Feature;

use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Branches\Infrastructure\Models\Store;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\Role;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * BR1: per-branch receipt text, invoice numbers per fiscal year, "COPY" on reprints and other
 * stores' stock at the till.
 */
class BranchReceiptsAndNumberingTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    public function test_a_branch_prints_its_own_receipt_header_and_footer_over_the_organizations(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $soap = $this->sellable($org, 'Soap', '10.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $soap, '20');

        $this->patchJson('/api/v1/organization', ['settings' => ['receipt_header' => 'Acme HQ', 'receipt_footer' => 'Thanks from Acme']])->assertOk();
        $first = $this->checkout($this->cart($store, [[$soap, '1']], [['cash', '10']]))->assertCreated()
            ->assertJsonPath('data.receipt.header', 'Acme HQ')
            ->assertJsonPath('data.receipt.footer', 'Thanks from Acme')
            ->assertJsonPath('data.receipt.prints', 0)
            ->json('data');

        $this->patchJson("/api/v1/branches/{$branch->id}", ['settings' => ['receipt_header' => str_repeat('x', 501)]])
            ->assertStatus(422)->assertJsonValidationErrors(['settings.receipt_header'], 'error.details');
        $this->patchJson("/api/v1/branches/{$branch->id}", ['settings' => ['receipt_header' => 'Acme Gulshan — open 9-9']])->assertOk()
            ->assertJsonPath('data.settings.receipt_header', 'Acme Gulshan — open 9-9')
            ->assertJsonPath('data.settings.receipt_footer', null);
        $this->getJson("/api/v1/branches/{$branch->id}")->assertOk()->assertJsonPath('data.settings.receipt_header', 'Acme Gulshan — open 9-9');

        // The branch header wins; the footer still comes from the organization.
        $this->getJson("/api/v1/sales/{$first['id']}")->assertOk()
            ->assertJsonPath('data.receipt.header', 'Acme Gulshan — open 9-9')
            ->assertJsonPath('data.receipt.footer', 'Thanks from Acme');

        // Emptying the branch text falls back to the organization's; other settings keys stay.
        $this->patchJson("/api/v1/branches/{$branch->id}", ['settings' => ['receipt_footer' => 'Gulshan says bye']])->assertOk()
            ->assertJsonPath('data.settings.receipt_header', 'Acme Gulshan — open 9-9')
            ->assertJsonPath('data.settings.receipt_footer', 'Gulshan says bye');
        $this->patchJson("/api/v1/branches/{$branch->id}", ['settings' => ['receipt_header' => null]])->assertOk()
            ->assertJsonPath('data.settings.receipt_header', null)
            ->assertJsonPath('data.settings.receipt_footer', 'Gulshan says bye');
        $this->getJson("/api/v1/sales/{$first['id']}")->assertOk()
            ->assertJsonPath('data.receipt.header', 'Acme HQ')
            ->assertJsonPath('data.receipt.footer', 'Gulshan says bye');
    }

    public function test_invoice_numbers_restart_each_fiscal_year_when_the_shop_says_so(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $soap = $this->sellable($org, 'Soap', '10.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $soap, '50');

        // Default: one running number per branch.
        $this->checkout($this->cart($store, [[$soap, '1']], [['cash', '10']]))->assertCreated()->assertJsonPath('data.number', 'INV-MAIN-000001');
        $this->checkout($this->cart($store, [[$soap, '1']], [['cash', '10']]))->assertCreated()->assertJsonPath('data.number', 'INV-MAIN-000002');

        $this->patchJson('/api/v1/organization', ['settings' => ['invoice_numbering' => 'monthly']])->assertStatus(422)
            ->assertJsonValidationErrors(['settings.invoice_numbering'], 'error.details');
        $this->patchJson('/api/v1/organization', ['settings' => ['invoice_numbering' => 'fiscal_year']])->assertOk()
            ->assertJsonPath('data.settings.invoice_numbering', 'fiscal_year');

        // July–June fiscal year (the accounting default): "2627" for July 2026 – June 2027; a new counter.
        $today = CarbonImmutable::now('Asia/Dhaka');
        $start = $today->setDate($today->year, 7, 1);
        $start = $start->greaterThan($today) ? $start->subYear() : $start;
        $label = $start->format('y').$start->addYear()->format('y');
        $this->checkout($this->cart($store, [[$soap, '1']], [['cash', '10']]))->assertCreated()->assertJsonPath('data.number', "INV-MAIN-{$label}-000001");
        $this->checkout($this->cart($store, [[$soap, '1']], [['cash', '10']]))->assertCreated()->assertJsonPath('data.number', "INV-MAIN-{$label}-000002");

        // A calendar fiscal year is labelled by its year; its own counter.
        $this->inTenant($org, fn () => app(AccountingSettings::class)->update($org->id, ['fiscal_year_start_month' => 1]));
        $this->checkout($this->cart($store, [[$soap, '1']], [['cash', '10']]))->assertCreated()->assertJsonPath('data.number', 'INV-MAIN-'.$today->format('Y').'-000001');

        // Back to continuous: the branch counter carries on where it was.
        $this->patchJson('/api/v1/organization', ['settings' => ['invoice_numbering' => 'continuous']])->assertOk();
        $this->checkout($this->cart($store, [[$soap, '1']], [['cash', '10']]))->assertCreated()->assertJsonPath('data.number', 'INV-MAIN-000003');
    }

    public function test_receipt_prints_are_counted_so_reprints_say_copy(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $mainBranch] = $this->provisionTenant();
        $soap = $this->sellable($org, 'Soap', '10.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $soap, '20');
        $sale = $this->checkout($this->cart($store, [[$soap, '1']], [['cash', '10']]))->assertCreated()->json('data');

        $this->postJson("/api/v1/sales/{$sale['id']}/receipt-prints")->assertOk()->assertJsonPath('data.receipt_prints', 1);
        $this->postJson("/api/v1/sales/{$sale['id']}/receipt-prints")->assertOk()->assertJsonPath('data.receipt_prints', 2);
        $this->getJson("/api/v1/sales/{$sale['id']}")->assertOk()->assertJsonPath('data.receipt.prints', 2)->assertJsonPath('data.status', 'completed');

        // A cashier of another branch cannot touch the sale.
        $north = $this->createBranch($org, 'NORTH');
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$north->id]);
        $this->actingAsUser($cashier)->postJson("/api/v1/sales/{$sale['id']}/receipt-prints")->assertNotFound();

        // AC0: in the sale's own branch, printing needs what opening the sale needs.
        $role = $this->inTenant($org, function () {
            $role = Role::query()->create(['name' => 'Stock only']);
            $role->permissions()->sync(['inventory.view']);

            return $role;
        });
        $stockClerk = $this->createUserWithRole($org, $role, [$mainBranch->id]);
        $this->actingAsUser($stockClerk)->postJson("/api/v1/sales/{$sale['id']}/receipt-prints")->assertNotFound();
        $this->assertSame(2, (int) \DB::table('sales')->where('id', $sale['id'])->value('receipt_prints'));
    }

    public function test_the_till_sees_the_other_stores_stock_of_its_own_organization_only(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        ['admin' => $adminB, 'organization' => $orgB] = $this->provisionTenant('Other Shop');
        $soap = $this->sellable($org, 'Soap', '10.00');
        $service = $this->sellable($org, 'Gift wrap', '5.00', ['service' => true]);
        $main = $this->mainStoreId($org);
        $north = $this->createBranch($org, 'NORTH');
        $northStore = $this->inTenant($org, fn () => Store::query()->where('branch_id', $north->id)->firstOrFail()->id);
        $this->actingAsUser($admin);
        $this->stockUp($main, $soap, '3');
        $this->stockUp($northStore, $soap, '12');

        $soapB = $this->sellable($orgB, 'Soap', '10.00');
        $this->actingAsUser($adminB)->stockUp($this->mainStoreId($orgB), $soapB, '99');

        $this->actingAsUser($admin);
        $this->getJson("/api/v1/pos/stock?store_id={$main}&variant_id={$soap->id}")->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.store_id', $northStore)
            ->assertJsonPath('data.0.store_code', 'MAIN')
            ->assertJsonPath('data.0.branch_name', 'Branch NORTH')
            ->assertJsonPath('data.0.on_hand', '12.000');
        // From the north store, the main store shows with its 3.
        $this->getJson("/api/v1/pos/stock?store_id={$northStore}&variant_id={$soap->id}")->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.store_id', $main)->assertJsonPath('data.0.on_hand', '3.000');
        // Untracked items have no stock anywhere; a foreign variant is unknown.
        $this->getJson("/api/v1/pos/stock?store_id={$main}&variant_id={$service->id}")->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/v1/pos/stock?store_id={$main}&variant_id={$soapB->id}")->assertStatus(422)
            ->assertJsonValidationErrors(['variant_id'], 'error.details');
    }
}
