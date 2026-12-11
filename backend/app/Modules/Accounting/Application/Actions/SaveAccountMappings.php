<?php

namespace App\Modules\Accounting\Application\Actions;

use App\Modules\Accounting\Application\Services\ChartOfAccounts;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * ACC3a: replaces the organization's account mappings (Settings → Account mapping). Each row
 * points a posting purpose at an account of the chart, organization-wide or (money purposes)
 * for one branch. The account must be active and of the purpose's type, and a money purpose
 * needs a money account. Only postings made from now on use the new accounts: journals are
 * append-only.
 */
class SaveAccountMappings
{
    public function __construct(
        private readonly ChartOfAccounts $chart,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  list<array{purpose: string, branch_id: ?string, account_id: string}>  $mappings
     *
     * @throws ValidationException
     */
    public function __invoke(string $organizationId, array $mappings, ?string $userId): void
    {
        $this->chart->ensureSeeded($organizationId);

        DB::transaction(function () use ($organizationId, $mappings, $userId) {
            // One save at a time per organization; the accounts are locked so they cannot be
            // deactivated or retyped between this check and the insert (SaveAccount locks too).
            DB::select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ["accounting:mappings:{$organizationId}"]);
            $this->validate($organizationId, $mappings);

            $old = $this->snapshot($organizationId);
            DB::table('account_mappings')->where('organization_id', $organizationId)->delete();
            $now = now();
            DB::table('account_mappings')->insert(array_map(fn (array $m) => [
                'id' => (string) Str::uuid7(),
                'organization_id' => $organizationId,
                'purpose' => $m['purpose'],
                'branch_id' => $m['branch_id'] ?? null,
                'account_id' => $m['account_id'],
                'updated_by' => $userId,
                'created_at' => $now,
                'updated_at' => $now,
            ], $mappings));

            $new = $this->snapshot($organizationId);
            if ($old !== $new) {
                $this->audit->record('accounting.mappings_updated', null, old: ['mappings' => $old], new: ['mappings' => $new]);
            }
        });
    }

    /**
     * @param  list<array{purpose: string, branch_id: ?string, account_id: string}>  $mappings
     *
     * @throws ValidationException
     */
    private function validate(string $organizationId, array $mappings): void
    {
        $accounts = DB::table('accounts')->where('organization_id', $organizationId)
            ->whereIn('id', array_values(array_unique(array_column($mappings, 'account_id'))))
            ->lockForUpdate()->get(['id', 'type', 'is_active', 'is_money'])->keyBy('id');
        $branches = DB::table('branches')->where('organization_id', $organizationId)
            ->whereIn('id', array_values(array_filter(array_column($mappings, 'branch_id'))))->pluck('id')->map(fn ($id) => (string) $id)->all();
        $categories = DB::table('expense_categories')->where('organization_id', $organizationId)->where('type', 'expense')
            ->pluck('id')->map(fn ($id) => (string) $id)->all();

        $errors = [];
        $seen = [];
        foreach ($mappings as $i => $m) {
            $purpose = $m['purpose'];
            $branchId = $m['branch_id'] ?? null;
            $category = str_starts_with($purpose, SystemAccount::EXPENSE_CATEGORY_PREFIX) ? substr($purpose, strlen(SystemAccount::EXPENSE_CATEGORY_PREFIX)) : null;

            if ($category !== null ? ! in_array($category, $categories, true) : ! in_array($purpose, SystemAccount::MAPPABLE, true)) {
                $errors["mappings.{$i}.purpose"] = ['This posting purpose cannot be mapped.'];

                continue;
            }
            $money = in_array($purpose, SystemAccount::MONEY_PURPOSES, true);
            if ($branchId !== null && (! $money || ! in_array($branchId, $branches, true))) {
                $errors["mappings.{$i}.branch_id"] = [$money ? 'Choose one of your branches.' : 'Only money accounts can differ by branch.'];
            }
            $slot = $purpose.'|'.($branchId ?? '');
            if (isset($seen[$slot])) {
                $errors["mappings.{$i}.purpose"] = ['This purpose is mapped twice.'];
            }
            $seen[$slot] = true;

            $account = $accounts->get($m['account_id']);
            $type = SystemAccount::naturalType($purpose);
            $errors += match (true) {
                $account === null => ["mappings.{$i}.account_id" => ['Choose an account of your chart.']],
                ! $account->is_active => ["mappings.{$i}.account_id" => ['This account is inactive.']],
                $account->type !== $type => ["mappings.{$i}.account_id" => ["Choose an account of type {$type}."]],
                $money && ! $account->is_money => ["mappings.{$i}.account_id" => ['Choose a money account (cash, bank or wallet).']],
                default => [],
            };
        }

        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
    }

    /**
     * The mappings as "purpose [branch] → code", sorted, for the audit trail.
     *
     * @return list<string>
     */
    private function snapshot(string $organizationId): array
    {
        return DB::table('account_mappings as m')->join('accounts as a', 'a.id', '=', 'm.account_id')
            ->leftJoin('branches as b', 'b.id', '=', 'm.branch_id')
            ->where('m.organization_id', $organizationId)
            ->orderBy('m.purpose')->orderBy('b.name')
            ->get(['m.purpose', 'b.name as branch', 'a.code'])
            ->map(fn ($r) => $r->purpose.($r->branch !== null ? " [{$r->branch}]" : '').' → '.$r->code)
            ->all();
    }
}
