<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplierBills;
use App\Modules\Purchasing\Tests\Concerns\BuildsSupplyChain;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/**
 * SC4a: the daily "Supplier bills due" alert — bills overdue and due within the configured days,
 * once per organization and local day, to users who pay suppliers (in their branch scope); also
 * in the owners' daily summary.
 */
class SupplierBillsDueAlertTest extends TestCase
{
    use BuildsSupplierBills, BuildsSupplyChain, InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    public function test_the_alert_goes_once_a_day_to_payers_in_their_branch_scope_and_follows_the_setting(): void
    {
        Mail::fake();
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant();
        ['admin' => $rivalAdmin] = $this->provisionTenant('Rival');
        $north = $this->createBranch($org, 'NORTH');
        $northStore = $this->inTenant($org, fn () => DB::table('stores')->where('branch_id', $north->id)->value('id'));
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant, [$main->id]);
        $northManager = $this->createUserWithRole($org, SystemRole::BranchManager, [$north->id]);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$main->id]); // no purchases.pay
        $supplier = $this->supplier($org);
        $variant = $this->stockedVariant($org);
        $store = $this->mainStoreId($org);
        $alerts = fn (User $user) => collect($this->actingAsUser($user)->getJson('/api/v1/notifications')->json('data'))
            ->where('type', 'purchasing.supplier_bills_due')->values();

        $this->travelTo(CarbonImmutable::parse('2026-11-20 01:30:00', 'UTC')); // 07:30 in Dhaka
        $this->actingAsUser($admin);
        $overdue = $this->bill($supplier->id, $store, $variant->id, '100', '2026-10-20', '2026-11-10');
        $this->bill($supplier->id, $store, $variant->id, '60', '2026-11-01', '2026-11-22');
        $this->bill($supplier->id, $store, $variant->id, '70', '2026-11-01', '2026-11-30');   // beyond 3 days
        $this->bill($supplier->id, $northStore, $variant->id, '40', '2026-11-01', '2026-11-15');
        $this->bill($supplier->id, $store, $variant->id, '10', '2026-11-01', '2026-11-05');
        $this->pay($supplier->id, $main->id, '10', '2026-11-20')->assertCreated();               // pays the 11-05 bill
        $this->artisan('purchasing:supplier-bills-due')->expectsOutputToContain('Sent 0 supplier bills due alert(s).')->assertSuccessful();

        // 08:30: the admin (every branch), the main branch accountant and the north manager.
        $this->travelTo(CarbonImmutable::parse('2026-11-20 02:30:00', 'UTC'));
        $this->artisan('purchasing:supplier-bills-due')->expectsOutputToContain('Sent 3 supplier bills due alert(s).')->assertSuccessful();
        $data = $alerts($admin)->sole()['data'];
        $this->assertSame('Supplier bills due', $data['title']);
        $this->assertSame('2 bills overdue (140.00); 1 bill due within 3 days (60.00).', $data['message']);
        $this->assertSame([2, '140.00', 1, '60.00', 3, '2026-11-20', '/purchasing/bills'],
            [$data['overdue_count'], $data['overdue_amount'], $data['due_soon_count'], $data['due_soon_amount'], $data['days_ahead'], $data['date'], $data['link']]);
        $this->assertSame(['2026-11-10', '2026-11-15', '2026-11-22'], array_column($data['items'], 'due_date'));
        $this->assertSame([$overdue['number'], 'Pran Distribution', '100.00'], [$data['items'][0]['number'], $data['items'][0]['supplier'], $data['items'][0]['open']]);
        $this->assertSame([1, '100.00', 1], [$alerts($accountant)->sole()['data']['overdue_count'], $alerts($accountant)->sole()['data']['overdue_amount'], $alerts($accountant)->sole()['data']['due_soon_count']]);
        $this->assertSame([1, '40.00', 0], [$alerts($northManager)->sole()['data']['overdue_count'], $alerts($northManager)->sole()['data']['overdue_amount'], $alerts($northManager)->sole()['data']['due_soon_count']]);
        $this->assertCount(0, $alerts($cashier));
        $this->assertCount(0, $alerts($rivalAdmin));

        // The owners' daily summary carries the same digest for those who pay suppliers.
        $this->artisan('reports:daily-summary --any-hour')->assertSuccessful();
        $summary = collect($this->actingAsUser($admin)->getJson('/api/v1/notifications')->json('data'))->firstWhere('type', 'reports.daily_summary')['data'];
        $this->assertSame([2, '140.00', 1], [$summary['supplier_bills']['overdue_count'], $summary['supplier_bills']['overdue_amount'], $summary['supplier_bills']['due_soon_count']]);

        // Later the same day: nothing new.
        $this->travelTo(CarbonImmutable::parse('2026-11-20 10:00:00', 'UTC'));
        $this->artisan('purchasing:supplier-bills-due')->expectsOutputToContain('Sent 0 supplier bills due alert(s).');
        $this->assertSame(1, DB::table('alert_runs')->where('kind', 'supplier_bills_due')->count());

        // Switched off: nothing the next day; on with 14 days ahead: the 11-30 bill is listed too.
        $this->actingAsUser($admin)->patchJson('/api/v1/settings/alerts', ['supplier_bills_due' => false])->assertOk()->assertJsonPath('data.supplier_bills_due', false);
        $this->travelTo(CarbonImmutable::parse('2026-11-21 03:00:00', 'UTC'));
        $this->artisan('purchasing:supplier-bills-due')->expectsOutputToContain('Sent 0 supplier bills due alert(s).');
        $this->actingAsUser($admin)->patchJson('/api/v1/settings/alerts', ['supplier_bills_due' => true, 'supplier_bills_days_ahead' => 14])->assertOk();
        $this->patchJson('/api/v1/settings/alerts', ['supplier_bills_days_ahead' => 15])->assertUnprocessable();
        $this->artisan('purchasing:supplier-bills-due')->expectsOutputToContain('Sent 3 supplier bills due alert(s).');
        $latest = $alerts($admin)->first()['data'];
        $this->assertSame([2, 2, 14, '2026-11-21'], [$latest['overdue_count'], $latest['due_soon_count'], $latest['days_ahead'], $latest['date']]);
    }
}
