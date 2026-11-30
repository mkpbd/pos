<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/**
 * SC5: the daily "Overdue purchase orders" alert — orders at least a day late and follow-ups due,
 * once per organization and local day, to users who manage purchases (in their branch scope);
 * also in the owners' daily summary.
 */
class OverduePurchaseOrdersAlertTest extends TestCase
{
    use BuildsProcurement, RefreshDatabase;

    /**
     * @return array<string, mixed>
     */
    private function placed(string $supplierId, string $store, string $variantId, string $expected): array
    {
        $order = $this->postJson('/api/v1/purchasing/orders', [
            'supplier_id' => $supplierId, 'store_id' => $store, 'order_date' => '2026-11-01', 'expected_date' => $expected,
            'lines' => [['variant_id' => $variantId, 'quantity' => '3', 'unit_cost' => '10', 'tax_rate' => '0']],
        ])->assertCreated()->json('data');
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/place")->assertOk();

        return $order;
    }

    public function test_the_alert_goes_once_a_day_to_buyers_in_their_branch_scope_and_follows_the_setting(): void
    {
        Mail::fake();
        ['admin' => $admin, 'org' => $org, 'branch' => $main, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        ['admin' => $rivalAdmin] = $this->provisionTenant('Rival');
        $north = $this->createBranch($org, 'NORTH');
        $northStore = $this->inTenant($org, fn () => DB::table('stores')->where('branch_id', $north->id)->value('id'));
        $buyer = $this->createUserWithRole($org, SystemRole::InventoryManager, [$main->id]);
        $northManager = $this->createUserWithRole($org, SystemRole::BranchManager, [$north->id]);
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant, [$main->id]); // view only
        $pran = $this->supplier($org, 'Pran');
        $alerts = fn (User $user) => collect($this->actingAsUser($user)->getJson('/api/v1/notifications')->json('data'))
            ->where('type', 'purchasing.purchase_orders_overdue')->values();

        $this->travelTo(CarbonImmutable::parse('2026-11-19 04:00:00', 'UTC'));
        $this->actingAsUser($admin);
        $late = $this->placed($pran->id, $store, $juice->id, '2026-11-15');
        $this->placed($pran->id, $store, $juice->id, '2026-11-20');                       // due today: not overdue
        $chased = $this->placed($pran->id, $store, $juice->id, '2026-11-25');
        $this->postJson("/api/v1/purchasing/orders/{$chased['id']}/follow-ups", ['note' => 'Call again', 'next_follow_up_on' => '2026-11-20'])->assertCreated();
        $northLate = $this->placed($pran->id, $northStore, $juice->id, '2026-11-18');

        $this->travelTo(CarbonImmutable::parse('2026-11-20 01:30:00', 'UTC')); // 07:30 in Dhaka
        $this->artisan('purchasing:overdue-orders')->expectsOutputToContain('Sent 0 overdue purchase order alert(s).')->assertSuccessful();

        // 08:30: the admin (every branch), the main branch buyer and the north manager.
        $this->travelTo(CarbonImmutable::parse('2026-11-20 02:30:00', 'UTC'));
        $this->artisan('purchasing:overdue-orders')->expectsOutputToContain('Sent 3 overdue purchase order alert(s).')->assertSuccessful();
        $data = $alerts($admin)->sole()['data'];
        $this->assertSame('Overdue purchase orders', $data['title']);
        $this->assertSame('2 purchase orders overdue (up to 5 days late); 1 follow-up due.', $data['message']);
        $this->assertSame([2, 5, 1, '2026-11-20', '/purchasing/expected-deliveries'],
            [$data['overdue_count'], $data['most_days_late'], $data['follow_ups_due_count'], $data['date'], $data['link']]);
        $this->assertSame([$late['number'], $northLate['number']], array_column($data['items'], 'number'));
        $this->assertSame(['Pran', '2026-11-15', 5, '30.00'], [$data['items'][0]['supplier'], $data['items'][0]['expected_date'], $data['items'][0]['days_late'], $data['items'][0]['open_value']]);
        $this->assertSame([$chased['number'], '2026-11-20'], [$data['follow_ups'][0]['number'], $data['follow_ups'][0]['next_follow_up_on']]);
        $this->assertSame([1, 1], [$alerts($buyer)->sole()['data']['overdue_count'], $alerts($buyer)->sole()['data']['follow_ups_due_count']]);
        $this->assertSame('1 purchase order overdue (up to 2 days late); 0 follow-ups due.', $alerts($northManager)->sole()['data']['message']);
        $this->assertCount(0, $alerts($accountant));
        $this->assertCount(0, $alerts($rivalAdmin));

        // The owners' daily summary carries the same digest for those who manage purchases.
        $this->artisan('reports:daily-summary --any-hour')->assertSuccessful();
        $summary = fn (User $user) => collect($this->actingAsUser($user)->getJson('/api/v1/notifications')->json('data'))->firstWhere('type', 'reports.daily_summary')['data'];
        $this->assertSame([2, 1], [$summary($admin)['overdue_purchase_orders']['overdue_count'], $summary($admin)['overdue_purchase_orders']['follow_ups_due_count']]);
        $this->assertNull($summary($accountant)['overdue_purchase_orders']);

        // Later the same day: nothing new.
        $this->travelTo(CarbonImmutable::parse('2026-11-20 10:00:00', 'UTC'));
        $this->artisan('purchasing:overdue-orders')->expectsOutputToContain('Sent 0 overdue purchase order alert(s).');
        $this->assertSame(1, DB::table('alert_runs')->where('kind', 'purchase_orders_overdue')->count());

        // Switched off: nothing the next day; back on: sent again.
        $this->actingAsUser($admin)->patchJson('/api/v1/settings/alerts', ['purchase_orders_overdue' => false])->assertOk()->assertJsonPath('data.purchase_orders_overdue', false);
        $this->patchJson('/api/v1/settings/alerts', ['purchase_orders_overdue' => 'maybe'])->assertUnprocessable();
        $this->travelTo(CarbonImmutable::parse('2026-11-21 03:00:00', 'UTC'));
        $this->artisan('purchasing:overdue-orders')->expectsOutputToContain('Sent 0 overdue purchase order alert(s).');
        $this->actingAsUser($admin)->patchJson('/api/v1/settings/alerts', ['purchase_orders_overdue' => true])->assertOk();
        $this->artisan('purchasing:overdue-orders')->expectsOutputToContain('Sent 3 overdue purchase order alert(s).');
        $latest = $alerts($admin)->first()['data'];
        $this->assertSame([3, 6, 1, '2026-11-21'], // yesterday's delivery is late now too; the follow-up is still due
            [$latest['overdue_count'], $latest['most_days_late'], $latest['follow_ups_due_count'], $latest['date']]);
    }
}
