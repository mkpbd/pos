<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Application\Services\AutomaticPosting;
use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * ACC1 §3: the journals of expenses / other income and their voids, stock adjustments and stocktakes.
 */
class ExpenseAndStockPostingTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    public function test_expenses_post_to_their_category_account_income_to_other_income_and_voids_reverse(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $this->actingAsUser($admin);
        $rent = $this->postJson('/api/v1/expense-categories', ['type' => 'expense', 'name' => 'Rent'])->assertCreated()->json('data');
        $commission = $this->postJson('/api/v1/expense-categories', ['type' => 'income', 'name' => 'Commission'])->assertCreated()->json('data');
        $record = fn (array $data) => $this->postJson('/api/v1/expenses', $data + ['branch_id' => $branch->id, 'occurred_on' => $this->today()], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated()->json('data');

        $expense = $record(['type' => 'expense', 'expense_category_id' => $rent['id'], 'amount' => '15000', 'method' => 'bank_transfer', 'party' => 'Landlord']);
        $income = $record(['type' => 'income', 'expense_category_id' => $commission['id'], 'amount' => '200', 'method' => 'mobile_banking']);

        $key = "expense_category:{$rent['id']}";
        $this->assertSame(["dr {$key} 15000.00", 'cr bank 15000.00'], $this->journalLines('expense', $expense['id'], branchId: $branch->id));
        $this->assertSame(['dr mobile 200.00', 'cr other_income 200.00'], $this->journalLines('expense', $income['id'], branchId: $branch->id));
        // The category's account was created under 6010 Operating expenses, named after it.
        $account = DB::table('accounts')->where('system_key', $key)->first();
        $this->assertSame('Rent', $account->name);
        $this->assertSame('expense', $account->type);
        $this->assertSame(DB::table('accounts')->where('organization_id', $org->id)->where('system_key', 'expenses')->value('id'), $account->parent_id);

        $this->postJson("/api/v1/expenses/{$expense['id']}/void", ['reason' => 'Entered twice'])->assertOk();
        $this->assertSame(["cr {$key} 15000.00", 'dr bank 15000.00'], $this->journalLines('expense_void', $expense['id'], 'reversal', $branch->id));
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(1, $this->journalCount('expense_void', $expense['id']));
        $this->assertSame(1, $this->journalCount('expense', $expense['id']));
    }

    public function test_adjustments_post_opening_stock_gains_and_losses_at_their_stored_cost(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $juice = $this->stockedVariant($org, 'Mango Juice');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);

        $opening = $this->adjust($store, 'opening', ['variant_id' => $juice->id, 'quantity' => '10', 'unit_cost' => '40'])->json('data');
        $damage = $this->adjust($store, 'damage', ['variant_id' => $juice->id, 'quantity' => '-2'])->json('data');
        $found = $this->adjust($store, 'correction', ['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '40.125'])->json('data');

        $this->assertSame(['dr inventory 400.00', 'cr opening_equity 400.00'], $this->journalLines('stock_adjustment', $opening['id'], branchId: $branch->id));
        $this->assertSame(['dr inventory_adjustments 80.00', 'cr inventory 80.00'], $this->journalLines('stock_adjustment', $damage['id'], branchId: $branch->id));
        // 1 × 40.125 → 40.13 (rounded once per line).
        $this->assertSame(['dr inventory 40.13', 'cr inventory_adjustments 40.13'], $this->journalLines('stock_adjustment', $found['id']));

        // Free stock (cost 0) has nothing to post: no journal, and not counted as unposted.
        $free = $this->adjust($store, 'correction', ['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '0'])->json('data');
        $this->assertSame(0, $this->journalCount('stock_adjustment', $free['id']));
        $this->assertSame([], $this->inTenant($org, fn () => app(AutomaticPosting::class)->unposted($org->id, 'stock_adjustment', '2020-01-01')->pluck('source_id')->all()));
    }

    public function test_a_stocktake_posts_its_count_differences_once_and_not_as_a_separate_adjustment(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $cola = $this->stockedVariant($org, 'Cola');
        $chips = $this->stockedVariant($org, 'Chips');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->adjust($store, 'opening', ['variant_id' => $cola->id, 'quantity' => '10', 'unit_cost' => '30']);
        $this->adjust($store, 'opening', ['variant_id' => $chips->id, 'quantity' => '5', 'unit_cost' => '12']);

        $id = $this->postJson('/api/v1/inventory/stocktakes', ['store_id' => $store, 'scope' => 'all'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/inventory/stocktakes/{$id}/start")->assertOk();
        // Cola: 2 missing (60); chips: 1 found (12).
        $this->putJson("/api/v1/inventory/stocktakes/{$id}/lines", ['lines' => [
            ['variant_id' => $cola->id, 'counted_quantity' => '8'],
            ['variant_id' => $chips->id, 'counted_quantity' => '6'],
        ]])->assertOk();
        $this->postJson("/api/v1/inventory/stocktakes/{$id}/post", ['uncounted_policy' => 'ignore'])->assertOk();

        $this->assertSame([
            'dr inventory 12.00', 'cr inventory_adjustments 12.00', 'dr inventory_adjustments 60.00', 'cr inventory 60.00',
        ], $this->journalLines('stocktake', $id, branchId: $branch->id));
        $adjustmentId = DB::table('stocktakes')->where('id', $id)->value('adjustment_id');
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(0, $this->journalCount('stock_adjustment', $adjustmentId));
        $this->assertSame(1, $this->journalCount('stocktake', $id));
    }
}
