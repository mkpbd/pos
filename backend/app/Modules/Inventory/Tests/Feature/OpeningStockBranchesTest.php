<?php

namespace App\Modules\Inventory\Tests\Feature;

use App\Modules\Branches\Infrastructure\Models\Branch;
use App\Modules\Imports\Tests\Concerns\UploadsImports;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * Module audit 15. IE-01: a store code used in several branches (every branch has a MAIN) is
 * looked up among the uploader's branches only and never guessed; the optional `branch` column
 * says which. IE-02: a user limited to some branches sees, runs and cancels only their own
 * opening stock imports.
 */
class OpeningStockBranchesTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, RefreshDatabase, UploadsImports;

    private const HEADER = ['sku_or_barcode', 'store', 'branch', 'quantity', 'unit_cost', 'batch_number', 'expires_on'];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
    }

    public function test_a_store_code_found_in_several_branches_needs_the_branch_column(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant();
        $juice = $this->stockedVariant($org, 'Juice');
        $tea = $this->stockedVariant($org, 'Tea');
        $b2 = $this->createBranch($org, 'B2');
        $this->actingAsUser($admin);
        $warehouse = $this->postJson("/api/v1/branches/{$main->id}/stores", ['code' => 'WH', 'name' => 'Warehouse', 'type' => 'warehouse'])->assertCreated()->json('data.id');

        // Without the branch: MAIN is in both branches, so it is refused, not guessed; WH is only in one.
        $id = $this->upload('opening_stock', $this->csvFile([
            ['sku_or_barcode', 'store', 'quantity'],
            [$juice->sku, 'MAIN', 10],
            [$tea->sku, 'wh', 3],
        ]))->assertCreated()->assertJsonPath('data.status', 'validated')->assertJsonPath('data.rows_error', 1)->json('data.id');
        $errors = $this->getJson("/api/v1/imports/{$id}")->json('data.errors');
        $this->assertSame([['row' => 2, 'column' => 'branch', 'message' => 'Store MAIN is in more than one of your branches (Branch B2, '.$main->name.'): fill in the Branch column with the branch code or name.']], $errors);

        // With the branch, by name or by code (any case); an unknown branch is refused on its column.
        $id = $this->upload('opening_stock', $this->csvFile([
            self::HEADER,
            [$juice->sku, 'MAIN', $main->name, 10, '12.50', null, null],
            [$tea->sku, 'Main Store', 'b2', 4, null, null, null],
            [$tea->sku, 'WH', null, 3, null, null, null],
            [$juice->sku, 'MAIN', 'NOPE', 1, null, null, null],
            [$juice->sku, 'main', $main->code, 2, null, null, null],
        ]))->assertCreated()->json('data.id');
        $this->assertSame([
            ['row' => 5, 'column' => 'branch', 'message' => 'Branch NOPE does not exist, is inactive, has no active store or is not one of your branches.'],
            ['row' => 6, 'column' => null, 'message' => 'Duplicate row: the same record is already on row 2.'],
        ], $this->getJson("/api/v1/imports/{$id}")->json('data.errors'));
        $this->postJson("/api/v1/imports/{$id}/run")->assertOk();
        $this->getJson("/api/v1/imports/{$id}")->assertJsonPath('data.status', 'completed')->assertJsonPath('data.created', 3);

        $this->assertSame('10.000', $this->onHand($juice->id, $this->mainStoreOf($org, $main)));
        $this->assertSame('4.000', $this->onHand($tea->id, $this->mainStoreOf($org, $b2)));
        $this->assertSame('3.000', $this->onHand($tea->id, $warehouse));
        $this->assertSame('0', $this->onHand($juice->id, $this->mainStoreOf($org, $b2)));
    }

    public function test_a_user_limited_to_one_branch_finds_their_own_main_store_only(): void
    {
        ['organization' => $org, 'branch' => $main] = $this->provisionTenant();
        $juice = $this->stockedVariant($org, 'Juice');
        $b2 = $this->createBranch($org, 'B2');
        $limited = $this->createUserWithRole($org, SystemRole::InventoryManager, [$main->id]);
        $this->actingAsUser($limited);
        $this->withHeaders(['X-Branch-Id' => $main->id]);

        $id = $this->upload('opening_stock', $this->csvFile([
            self::HEADER,
            [$juice->sku, 'MAIN', null, 7, null, null, null],
            [$juice->sku, 'MAIN', 'B2', 1, null, null, null],
        ]))->assertCreated()->assertJsonPath('data.rows_valid', 1)->json('data.id');
        $this->assertSame(
            [['row' => 3, 'column' => 'branch', 'message' => 'Branch B2 does not exist, is inactive, has no active store or is not one of your branches.']],
            $this->getJson("/api/v1/imports/{$id}")->json('data.errors'),
        );
        $this->postJson("/api/v1/imports/{$id}/run")->assertOk();

        $this->assertSame('7.000', $this->onHand($juice->id, $this->mainStoreOf($org, $main)));
        $this->assertSame('0', $this->onHand($juice->id, $this->mainStoreOf($org, $b2)));
    }

    public function test_a_user_limited_to_some_branches_sees_and_runs_only_their_own_opening_stock_imports(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant();
        $juice = $this->stockedVariant($org, 'Juice');
        $b2 = $this->createBranch($org, 'B2');
        $limited = $this->createUserWithRole($org, SystemRole::InventoryManager, [$b2->id]);
        $file = fn (string $branch) => $this->csvFile([self::HEADER, [$juice->sku, 'MAIN', $branch, 5, null, null, null], ['NOPE-404', 'MAIN', $branch, 3, '99.99', null, null]]);

        $this->actingAsUser($admin);
        $theirs = $this->upload('opening_stock', $file($main->code))->assertCreated()->json('data.id');
        $suppliers = $this->upload('suppliers', $this->csvFile([['name'], ['Acme Supplies']]))->assertCreated()->json('data.id');

        $this->actingAsUser($limited);
        $this->withHeaders(['X-Branch-Id' => $b2->id]);
        $own = $this->upload('opening_stock', $file('B2'))->assertCreated()->json('data.id');

        // Organization-wide types (suppliers) stay visible; another user's opening stock does not.
        $listed = collect($this->getJson('/api/v1/imports')->assertOk()->json('data'))->pluck('id')->all();
        $this->assertEqualsCanonicalizing([$own, $suppliers], $listed);
        $this->assertSame([$own], $this->getJson('/api/v1/imports?type=opening_stock')->json('data.*.id'));
        $this->getJson("/api/v1/imports/{$theirs}")->assertNotFound();
        $this->get("/api/v1/imports/{$theirs}/errors.csv")->assertNotFound();
        $this->postJson("/api/v1/imports/{$theirs}/run")->assertNotFound();
        $this->postJson("/api/v1/imports/{$theirs}/cancel")->assertNotFound();
        $this->getJson("/api/v1/imports/{$suppliers}")->assertOk();

        // Their own import works as before.
        $this->get("/api/v1/imports/{$own}/errors.csv")->assertOk();
        $this->postJson("/api/v1/imports/{$own}/run")->assertOk();
        $this->getJson("/api/v1/imports/{$own}")->assertOk()->assertJsonPath('data.status', 'completed');

        // Nothing happened to the admin's import or its branch's stock.
        $this->assertSame('validated', DB::table('imports')->where('id', $theirs)->value('status'));
        $this->assertSame('0', $this->onHand($juice->id, $this->mainStoreOf($org, $main)));
        $this->assertSame('5.000', $this->onHand($juice->id, $this->mainStoreOf($org, $b2)));
        $this->assertSame(0, DB::table('audit_logs')->where('action', 'import.started')->where('subject_id', $theirs)->count());

        // A user with every branch still sees and runs everyone's.
        $this->actingAsUser($admin);
        $this->withHeaders(['X-Branch-Id' => $main->id]);
        $this->assertEqualsCanonicalizing([$theirs, $own, $suppliers], collect($this->getJson('/api/v1/imports')->json('data'))->pluck('id')->all());
        $this->getJson("/api/v1/imports/{$own}")->assertOk();
        $this->postJson("/api/v1/imports/{$theirs}/run")->assertOk();
        $this->assertSame('5.000', $this->onHand($juice->id, $this->mainStoreOf($org, $main)));
    }

    private function mainStoreOf(Organization $org, Branch $branch): string
    {
        return (string) DB::table('stores')->where('organization_id', $org->id)->where('branch_id', $branch->id)->where('code', 'MAIN')->value('id');
    }

    private function onHand(string $variantId, string $storeId): string
    {
        return (string) (DB::table('stock_movements')->where('variant_id', $variantId)->where('store_id', $storeId)->sum('quantity') ?: '0');
    }
}
