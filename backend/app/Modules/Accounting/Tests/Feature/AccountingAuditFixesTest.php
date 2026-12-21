<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Infrastructure\Models\Account;
use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Audit 8 (docs/audit/modules/accounting-audit.md), AC-01: writes that cover the whole
 * organization need access to every branch; a branch-limited accountant keeps their own branch.
 */
class AccountingAuditFixesTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    /**
     * Signs in as the organization admin; returns the organization, its branch and account ids by code.
     *
     * @return array{0: object, 1: object, 2: array<string, string>}
     */
    private function books(): array
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $this->getJson('/api/v1/accounting/accounts')->assertOk();

        return [$org, $branch, Account::query()->pluck('id', 'code')->all()];
    }

    private function key(): array
    {
        return ['Idempotency-Key' => (string) Str::uuid()];
    }

    /** @param  array<string, string>  $ids */
    private function journalBody(array $ids, ?string $branchId): array
    {
        return array_filter(['date' => now()->toDateString(), 'memo' => 'Audit', 'branch_id' => $branchId, 'lines' => [
            ['account_id' => $ids['1010'], 'debit' => '100'], ['account_id' => $ids['4010'], 'credit' => '100'],
        ]], fn ($v) => $v !== null);
    }

    /** @param  array<string, string>  $ids */
    private function transferBody(array $ids, ?string $branchId): array
    {
        return array_filter(['date' => now()->toDateString(), 'from_account_id' => $ids['1010'], 'to_account_id' => $ids['1040'],
            'amount' => '10', 'memo' => 'Audit', 'branch_id' => $branchId], fn ($v) => $v !== null);
    }

    public function test_a_branch_limited_accountant_cannot_change_organization_wide_books(): void
    {
        [$org, $branch, $ids] = $this->books();
        $journalsBefore = Journal::query()->count();
        $accountsBefore = Account::query()->count();
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]));

        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => now()->subDay()->toDateString()])->assertForbidden();
        $this->postJson('/api/v1/accounting/repost', [])->assertForbidden();
        $this->postJson('/api/v1/accounting/accounts', ['code' => '6999', 'name' => 'Audit', 'type' => 'expense'])->assertForbidden();
        $this->patchJson("/api/v1/accounting/accounts/{$ids['4010']}", ['name' => 'Renamed'])->assertForbidden();
        $this->deleteJson("/api/v1/accounting/accounts/{$ids['4010']}")->assertForbidden();
        $this->postJson('/api/v1/accounting/journals', $this->journalBody($ids, null), $this->key())->assertForbidden();
        $this->postJson('/api/v1/accounting/opening-balances', ['date' => '2026-07-01', 'lines' => [['account_id' => $ids['1010'], 'debit' => '1000']]], $this->key())
            ->assertForbidden();
        $this->getJson('/api/v1/accounting/opening-balances')->assertForbidden();
        $this->postJson('/api/v1/accounting/transfers', $this->transferBody($ids, null), $this->key())->assertForbidden();

        $this->assertSame($journalsBefore, Journal::query()->count());
        $this->assertSame($accountsBefore, Account::query()->count());
        $this->assertNotSame('Renamed', Account::query()->find($ids['4010'])->name);
        $this->getJson('/api/v1/accounting/settings')->assertOk()->assertJsonPath('data.locked_through', null);
    }

    public function test_a_branch_limited_accountant_keeps_their_own_branch_and_reads(): void
    {
        [$org, $branch, $ids] = $this->books();
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]));

        $this->getJson('/api/v1/accounting/accounts')->assertOk();
        $this->getJson('/api/v1/accounting/settings')->assertOk();
        $this->getJson('/api/v1/accounting/opening-balances?branch_id='.$branch->id)->assertOk();

        $journal = $this->postJson('/api/v1/accounting/journals', $this->journalBody($ids, $branch->id), $this->key())
            ->assertCreated()->assertJsonPath('data.branch_id', $branch->id);
        $this->getJson('/api/v1/accounting/journals/'.$journal->json('data.id'))->assertOk();
        $this->postJson('/api/v1/accounting/opening-balances', ['date' => '2026-07-01', 'branch_id' => $branch->id,
            'lines' => [['account_id' => $ids['1010'], 'debit' => '1000']]], $this->key())->assertCreated();
        $this->postJson('/api/v1/accounting/transfers', $this->transferBody($ids, $branch->id), $this->key())->assertCreated();
    }

    public function test_an_accountant_with_every_branch_still_changes_organization_wide_books(): void
    {
        [$org, , $ids] = $this->books();
        // The Accountant role is not org-wide by itself: "every branch" is `branches.access_all`.
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant);
        $this->patchJson("/api/v1/users/{$accountant->id}", [
            'permission_overrides' => [['permission' => 'branches.access_all', 'effect' => 'grant']],
        ])->assertOk();
        $this->actingAsUser($accountant);

        $lock = now()->subDay()->toDateString();
        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => $lock])->assertOk()->assertJsonPath('data.locked_through', $lock);
        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => null])->assertOk();
        $this->postJson('/api/v1/accounting/accounts', ['code' => '6999', 'name' => 'Audit', 'type' => 'expense'])->assertCreated();
        $this->postJson('/api/v1/accounting/journals', $this->journalBody($ids, null), $this->key())
            ->assertCreated()->assertJsonPath('data.branch_id', null);
        $this->postJson('/api/v1/accounting/transfers', $this->transferBody($ids, null), $this->key())->assertCreated();
        $this->getJson('/api/v1/accounting/opening-balances')->assertOk();
        $this->postJson('/api/v1/accounting/repost', [])->assertStatus(202);
    }
}
