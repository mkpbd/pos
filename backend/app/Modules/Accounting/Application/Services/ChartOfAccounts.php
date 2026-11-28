<?php

namespace App\Modules\Accounting\Application\Services;

use App\Modules\Accounting\Domain\AccountType;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * ACC1: the organization's chart of accounts — the default (Bangladesh small retail) chart is
 * seeded on first use, and accounts are found by system key for the posting rules (per-category
 * expense accounts are created under 6010 when first used). Concurrent first uses are absorbed
 * by the unique indexes.
 */
class ChartOfAccounts
{
    public function ensureSeeded(string $organizationId): void
    {
        if (DB::table('accounts')->where('organization_id', $organizationId)->where('system_key', SystemAccount::EXPENSES)->exists()) {
            return;
        }

        $now = now();
        DB::table('accounts')->insertOrIgnore(array_map(fn (string $code, array $account) => [
            'id' => (string) Str::uuid7(),
            'organization_id' => $organizationId,
            'code' => (string) $code,
            'name' => $account[0],
            'type' => $account[1],
            'parent_id' => null,
            'system_key' => $account[2],
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ], array_keys(SystemAccount::DEFAULT_CHART), SystemAccount::DEFAULT_CHART));
    }

    /**
     * Account ids by system key. Unknown "expense_category:<id>" keys are created under 6010,
     * named from $names[key] (default "Expense category").
     *
     * @param  list<string>  $keys
     * @param  array<string, string|null>  $names
     * @return array<string, string> key => account id
     *
     * @throws BusinessRuleViolation ACCOUNT_NOT_FOUND
     */
    public function idsByKey(string $organizationId, array $keys, array $names = []): array
    {
        $keys = array_values(array_unique($keys));
        $ids = $this->lookup($organizationId, $keys);
        $missing = array_diff($keys, array_keys($ids));

        if ($missing !== []) {
            $this->ensureSeeded($organizationId);
            foreach ($missing as $key) {
                if (str_starts_with($key, SystemAccount::EXPENSE_CATEGORY_PREFIX)) {
                    $this->createExpenseCategoryAccount($organizationId, $key, $names[$key] ?? null);
                }
            }
            $ids = $this->lookup($organizationId, $keys);
        }

        foreach ($keys as $key) {
            if (! isset($ids[$key])) {
                throw new BusinessRuleViolation('ACCOUNT_NOT_FOUND', "The chart of accounts has no account for \"{$key}\".");
            }
        }

        return $ids;
    }

    /**
     * @param  list<string>  $keys
     * @return array<string, string>
     */
    private function lookup(string $organizationId, array $keys): array
    {
        return DB::table('accounts')->where('organization_id', $organizationId)->whereIn('system_key', $keys)
            ->pluck('id', 'system_key')->map(fn ($id) => (string) $id)->all();
    }

    private function createExpenseCategoryAccount(string $organizationId, string $key, ?string $name): void
    {
        $parentId = DB::table('accounts')->where('organization_id', $organizationId)->where('system_key', SystemAccount::EXPENSES)->value('id');

        // The first free code 6011..6999 (a concurrent creator taking the same code just retries).
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $used = DB::table('accounts')->where('organization_id', $organizationId)
                ->whereBetween('code', ['6011', '6999'])->pluck('code')->all();
            $code = null;
            for ($n = 6011; $n <= 6999; $n++) {
                if (! in_array((string) $n, $used, true)) {
                    $code = (string) $n;
                    break;
                }
            }
            if ($code === null) {
                throw new BusinessRuleViolation('ACCOUNT_CODES_EXHAUSTED', 'No free account code is left under 6010.');
            }

            DB::table('accounts')->insertOrIgnore([
                'id' => (string) Str::uuid7(),
                'organization_id' => $organizationId,
                'code' => $code,
                'name' => Str::limit(trim((string) $name) !== '' ? trim((string) $name) : 'Expense category', 117),
                'type' => AccountType::EXPENSE,
                'parent_id' => $parentId,
                'system_key' => $key,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            if (DB::table('accounts')->where('organization_id', $organizationId)->where('system_key', $key)->exists()) {
                return;
            }
        }
    }
}
