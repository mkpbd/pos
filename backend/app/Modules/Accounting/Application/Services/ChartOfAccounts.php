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
 * by the unique indexes. ACC3a: a purpose mapped in account_mappings posts to the mapped account
 * instead (organization-wide, or per branch for money purposes).
 */
class ChartOfAccounts
{
    /**
     * Creates every default-chart system account the organization does not have yet — the whole
     * chart on first use, and (ACC1b) the system accounts added later for existing
     * organizations. A default code taken by another account moves to the next free code in its
     * thousand; a child (SystemAccount::PARENTS) is created once its parent exists.
     */
    public function ensureSeeded(string $organizationId): void
    {
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $existing = DB::table('accounts')->where('organization_id', $organizationId)->whereNotNull('system_key')
                ->pluck('id', 'system_key')->map(fn ($id) => (string) $id)->all();
            $missing = array_filter(SystemAccount::DEFAULT_CHART, fn (array $account) => ! isset($existing[$account[2]]));
            if ($missing === []) {
                return;
            }

            $used = array_flip(DB::table('accounts')->where('organization_id', $organizationId)->pluck('code')->map(fn ($c) => (string) $c)->all());
            $now = now();
            $rows = [];
            foreach ($missing as $code => $account) {
                $parentKey = SystemAccount::PARENTS[$account[2]] ?? null;
                if ($parentKey !== null && ! isset($existing[$parentKey])) {
                    continue; // next round, once the parent is there
                }
                $code = $this->freeCode((string) $code, $used);
                $used[$code] = true;
                $rows[] = [
                    'id' => (string) Str::uuid7(),
                    'organization_id' => $organizationId,
                    'code' => $code,
                    'name' => $account[0],
                    'type' => $account[1],
                    'parent_id' => $parentKey === null ? null : $existing[$parentKey],
                    'system_key' => $account[2],
                    'is_active' => true,
                    'is_money' => in_array($account[2], SystemAccount::MONEY, true),
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
            // A concurrent seeder taking the same code or key is absorbed by the unique indexes.
            DB::table('accounts')->insertOrIgnore($rows);
        }
    }

    /**
     * $code, or the next code after it in its thousand that no account uses.
     *
     * @param  array<string, mixed>  $used
     */
    private function freeCode(string $code, array $used): string
    {
        $end = intdiv((int) $code, 1000) * 1000 + 999;
        for ($n = (int) $code; $n <= $end; $n++) {
            if (! isset($used[(string) $n])) {
                return (string) $n;
            }
        }

        throw new BusinessRuleViolation('ACCOUNT_CODES_EXHAUSTED', "No free account code is left after {$code}.");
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

        // ACC3a: a purpose mapped for the whole organization posts to its mapped account.
        return array_replace($ids, $this->organizationAccounts($organizationId, $keys));
    }

    /**
     * ACC3a: the purposes mapped for the whole organization, purpose => account id.
     *
     * @param  list<string>  $keys
     * @return array<string, string>
     */
    public function organizationAccounts(string $organizationId, array $keys): array
    {
        return DB::table('account_mappings')->where('organization_id', $organizationId)->whereIn('purpose', $keys)->whereNull('branch_id')
            ->pluck('account_id', 'purpose')->map(fn ($id) => (string) $id)->all();
    }

    /**
     * ACC3a: the branch mappings of the purposes (money purposes only), purpose => branch id =>
     * account id. They win over idsByKey() for lines on that branch.
     *
     * @param  list<string>  $keys
     * @return array<string, array<string, string>>
     */
    public function branchAccounts(string $organizationId, array $keys): array
    {
        $result = [];
        $rows = DB::table('account_mappings')->where('organization_id', $organizationId)->whereIn('purpose', $keys)->whereNotNull('branch_id')
            ->get(['purpose', 'branch_id', 'account_id']);
        foreach ($rows as $row) {
            $result[$row->purpose][(string) $row->branch_id] = (string) $row->account_id;
        }

        return $result;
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
