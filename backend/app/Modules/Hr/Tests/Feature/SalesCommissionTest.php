<?php

namespace App\Modules\Hr\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Hr\Tests\Concerns\InteractsWithHr;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * HR3c: sales commission — the salesperson named at the till, what each employee sold net of
 * returns in a month, and the commission a salary run pays for it.
 */
class SalesCommissionTest extends TestCase
{
    use InteractsWithHr, InteractsWithSales, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    public function test_till_sales_are_attributed_to_a_salesperson_and_commission_is_figured_per_month_and_paid_by_payroll(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $seller = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $seller->forceFill(['name' => 'Rina Akter'])->save();
        $other = $this->createBranch($org, 'DHK');
        $outsider = $this->createUserWithRole($org, SystemRole::Cashier, [$other->id]);
        $store = $this->mainStoreId($org);
        $syrup = $this->sellable($org, 'Syrup', '100.00', ['tax' => '10']);
        $this->actingAsUser($admin);
        $this->stockUp($store, $syrup, '20', '40.00');

        // Rina (the cashier user) earns 2 % and Karim (the admin's employee) 1.5 %; Jamal has no commission.
        $rina = $this->hireEmployee($branch->id, ['name' => 'Rina Akter', 'phone' => '01711111111', 'user_id' => $seller->id, 'commission_percent' => '2']);
        $this->assertSame('2.00', $rina['commission_percent']);
        $karim = $this->hireEmployee($branch->id, ['user_id' => $admin->id, 'commission_percent' => '1.5']);
        $this->hireEmployee($branch->id, ['name' => 'Jamal', 'phone' => '01722222222']);
        $this->patchJson("/api/v1/hr/employees/{$rina['id']}", ['commission_percent' => '101'])->assertStatus(422)->assertJsonValidationErrors('commission_percent', 'error.details');

        // The till names who may be the salesperson in the store's branch.
        $people = $this->getJson("/api/v1/pos/salespeople?store_id={$store}")->assertOk()->json('data');
        $this->assertContains(['id' => $seller->id, 'name' => 'Rina Akter'], $people);
        $this->assertContains($admin->id, array_column($people, 'id'));
        $this->assertNotContains($outsider->id, array_column($people, 'id'));

        $this->travelTo(CarbonImmutable::parse('2026-11-15 10:00', 'Asia/Dhaka'));
        // Sale A: the admin rings up 2 × 100 (+10 % VAT = 220) for Rina → 200 net of tax to Rina.
        $saleA = $this->checkout($this->cart($store, [[$syrup, '2']], [['cash', '220']], ['sold_by_user_id' => $seller->id]))->assertCreated()
            ->assertJsonPath('data.sold_by', ['id' => $seller->id, 'name' => 'Rina Akter'])->json('data');
        // Sale B: the admin sells 1 × 100 themselves → 100 net to Karim; naming oneself stores nothing.
        $this->checkout($this->cart($store, [[$syrup, '1']], [['cash', '110']], ['sold_by_user_id' => $admin->id]))->assertCreated()->assertJsonPath('data.sold_by', null);
        // Nobody outside the branch, and no unknown user.
        $this->checkout($this->cart($store, [[$syrup, '1']], [['cash', '110']], ['sold_by_user_id' => $outsider->id]))->assertStatus(422)->assertJsonValidationErrors('sold_by_user_id', 'error.details');
        $this->checkout($this->cart($store, [[$syrup, '1']], [['cash', '110']], ['sold_by_user_id' => (string) Str::uuid()]))->assertStatus(422)->assertJsonValidationErrors('sold_by_user_id', 'error.details');
        // Sale C: Rina sells 3 × 100 at her own till → 300 net to her.
        $this->actingAsUser($seller);
        $this->checkout($this->cart($store, [[$syrup, '3']], [['cash', '330']]))->assertCreated()->assertJsonPath('data.cashier.id', $seller->id)->assertJsonPath('data.sold_by', null);
        $this->getJson("/api/v1/pos/salespeople?store_id={$store}")->assertOk();
        $this->getJson("/api/v1/hr/commission?branch_id={$branch->id}&month=2026-11")->assertForbidden();

        // One of Rina's syrups comes back (110 incl. VAT → 100 net off her sales).
        $this->actingAsUser($admin);
        $this->openSession($admin, $branch->id, '500.00');
        $this->postJson('/api/v1/returns', ['sale_id' => $saleA['id'], 'lines' => [['sale_line_id' => $saleA['lines'][0]['id'], 'quantity' => '1']], 'refunds' => [['method' => 'cash', 'amount' => '110']]], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertCreated()->assertJsonPath('data.status', 'completed');

        $report = $this->getJson("/api/v1/hr/commission?branch_id={$branch->id}&month=2026-11")->assertOk();
        $this->assertSame([
            ['code' => $karim['code'], 'percent' => '1.50', 'sale_count' => 1, 'sales' => '100.00', 'returns' => '0.00', 'net' => '100.00', 'commission' => '1.50'],
            ['code' => $rina['code'], 'percent' => '2.00', 'sale_count' => 2, 'sales' => '500.00', 'returns' => '100.00', 'net' => '400.00', 'commission' => '8.00'],
        ], array_map(fn (array $r) => array_intersect_key($r, array_flip(['code', 'percent', 'sale_count', 'sales', 'returns', 'net', 'commission'])), $report->json('data')));
        $this->assertSame(['sales' => '600.00', 'returns' => '100.00', 'net' => '500.00', 'commission' => '9.50'], $report->json('meta.totals'));
        // Another month: the same staff, nothing sold; another branch: nobody.
        $october = $this->getJson("/api/v1/hr/commission?branch_id={$branch->id}&month=2026-10")->assertOk();
        $this->assertSame(['0.00', '0.00'], array_column($october->json('data'), 'commission'));
        $this->assertSame('0.00', $october->json('meta.totals.commission'));
        $this->assertSame([], $this->getJson("/api/v1/hr/commission?branch_id={$other->id}&month=2026-11")->assertOk()->json('data'));

        // The salary run of November pays the commission on top of the gross.
        $this->travelTo(CarbonImmutable::parse('2026-12-05 10:00', 'Asia/Dhaka'));
        foreach ([$rina['id'] => '15000', $karim['id'] => '10000'] as $id => $basic) {
            $this->postJson("/api/v1/hr/employees/{$id}/salary", ['effective_from' => '2025-01-01', 'basic' => $basic])->assertCreated();
        }
        $run = $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'salary', 'period' => '2026-11'])->assertCreated()->json('data');
        $lines = collect($run['lines'])->keyBy('employee.id');
        $this->assertSame(['400.00', '2.00', '8.00', '15008.00'], [$lines[$rina['id']]['commission_sales'], $lines[$rina['id']]['commission_percent'], $lines[$rina['id']]['commission'], $lines[$rina['id']]['gross_earned']]);
        $this->assertSame(['100.00', '1.50', '1.50', '10001.50'], [$lines[$karim['id']]['commission_sales'], $lines[$karim['id']]['commission_percent'], $lines[$karim['id']]['commission'], $lines[$karim['id']]['gross_earned']]);
        $this->assertSame('9.50', $run['totals']['commission']);
        $csv = $this->getJson("/api/v1/hr/payroll-runs/{$run['id']}/salary-sheet?format=csv")->assertOk()->getContent();
        $this->assertStringContainsString('"Commission sales",Commission', $csv);
        $this->assertStringContainsString('400.00,8.00', $csv);
        // A bonus run pays no commission.
        $bonus = $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'bonus', 'period' => '2026-11', 'festival_name' => 'Eid'])->assertCreated()->json('data');
        $this->assertSame(['0.00', '0.00'], [$bonus['lines'][0]['commission'], $bonus['totals']['commission']]);

        // HR managers without payroll rights neither see nor set the percent.
        $hr = $this->roleUser($org, ['hr.view', 'hr.manage'], [$branch->id]);
        $this->actingAsUser($hr);
        $detail = $this->getJson("/api/v1/hr/employees/{$rina['id']}")->assertOk()->json('data');
        $this->assertArrayNotHasKey('commission_percent', $detail);
        $this->patchJson("/api/v1/hr/employees/{$rina['id']}", ['commission_percent' => '50'])->assertOk();
        $this->actingAsUser($admin);
        $this->assertSame('2.00', $this->getJson("/api/v1/hr/employees/{$rina['id']}")->json('data.commission_percent'));
    }

    /**
     * @param  list<string>  $permissions
     * @param  list<string>  $branchIds
     */
    private function roleUser(Organization $org, array $permissions, array $branchIds): User
    {
        $role = $this->inTenant($org, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Custom '.implode(',', $permissions)]);
            $role->permissions()->sync($permissions);

            return $role;
        });

        return $this->createUserWithRole($org, $role, $branchIds);
    }
}
