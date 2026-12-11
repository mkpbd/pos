<?php

namespace App\Modules\Accounting\Application\Queries;

use App\Modules\Accounting\Application\Services\ChartOfAccounts;
use App\Modules\Accounting\Domain\SystemAccount;
use Illuminate\Support\Facades\DB;

/**
 * ACC3a: what Settings → Account mapping shows — every mappable posting purpose with the
 * account it posts to by default, and the organization's mappings.
 */
class MappingQueries
{
    public function __construct(private readonly ChartOfAccounts $chart) {}

    /**
     * @return array{
     *     purposes: list<array{purpose: string, type: string, money: bool, name: ?string, is_active: bool, default_account_id: ?string, fallback: ?string}>,
     *     mappings: list<array{purpose: string, branch_id: ?string, account_id: string}>
     * }
     */
    public function forOrganization(string $organizationId): array
    {
        $this->chart->ensureSeeded($organizationId);
        $defaults = DB::table('accounts')->where('organization_id', $organizationId)->whereNotNull('system_key')
            ->pluck('id', 'system_key')->map(fn ($id) => (string) $id)->all();

        $purposes = array_map(fn (string $key) => [
            'purpose' => $key,
            'type' => (string) SystemAccount::naturalType($key),
            'money' => in_array($key, SystemAccount::MONEY_PURPOSES, true),
            'name' => null,
            'is_active' => true,
            // WAL1: a wallet posts to its fallback's account (mobile) until mapped.
            'default_account_id' => $defaults[SystemAccount::FALLBACKS[$key] ?? $key] ?? null,
            'fallback' => SystemAccount::FALLBACKS[$key] ?? null,
        ], SystemAccount::MAPPABLE);

        // Expense categories: their own account (created on first posting, so maybe not yet).
        $categories = DB::table('expense_categories')->where('organization_id', $organizationId)->where('type', 'expense')
            ->orderBy('name')->get(['id', 'name', 'is_active']);
        foreach ($categories as $category) {
            $key = SystemAccount::expenseCategory((string) $category->id);
            $purposes[] = [
                'purpose' => $key,
                'type' => (string) SystemAccount::naturalType($key),
                'money' => false,
                'name' => $category->name,
                'is_active' => (bool) $category->is_active,
                'default_account_id' => $defaults[$key] ?? null,
                'fallback' => null,
            ];
        }

        $mappings = DB::table('account_mappings')->where('organization_id', $organizationId)
            ->orderBy('purpose')->orderBy('branch_id')->get(['purpose', 'branch_id', 'account_id'])
            ->map(fn ($m) => ['purpose' => $m->purpose, 'branch_id' => $m->branch_id, 'account_id' => (string) $m->account_id])
            ->all();

        return ['purposes' => $purposes, 'mappings' => $mappings];
    }
}
