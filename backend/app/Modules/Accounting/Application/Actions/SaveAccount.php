<?php

namespace App\Modules\Accounting\Application\Actions;

use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Domain\AccountType;
use App\Modules\Accounting\Domain\StatementGroup;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Accounting\Infrastructure\Models\Account;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * ACC1: creates or edits an account (code, name, type, parent, active). The parent must be an
 * account of the same type and not the account itself or one of its children. System accounts
 * (the posting rules use them) can be renamed and re-coded but not retyped or deactivated; an
 * account with journal lines is not retyped either (ACCOUNT_IN_USE). Deleting is for unused,
 * non-system accounts only. ACC2: asset accounts may be money accounts (is_money, with optional
 * bank name / account number / branch); the default chart's money accounts stay money accounts.
 */
class SaveAccount
{
    public function __construct(
        private readonly AccountingSettings $settings,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{code?: string, name?: string, type?: string, parent_id?: ?string, is_active?: bool, is_money?: bool, bank_name?: ?string, account_number?: ?string, bank_branch?: ?string}  $data
     *
     * @throws BusinessRuleViolation ACCOUNT_SYSTEM, ACCOUNT_IN_USE, ACCOUNT_MAPPED
     */
    public function __invoke(string $organizationId, ?Account $account, array $data): Account
    {
        $this->settings->get($organizationId);

        return DB::transaction(function () use ($organizationId, $account, $data) {
            $old = $account === null ? [] : self::audited($account);
            $account ??= new Account(['organization_id' => $organizationId, 'is_active' => true]);
            $type = $data['type'] ?? $account->type;
            if ($account->exists) {
                // Serializes with SaveAccountMappings, which locks the accounts it maps.
                Account::query()->whereKey($account->id)->lockForUpdate()->first();
                $this->assertMappingKept($account, $data, $type);
            }

            if ($account->exists && $type !== $account->type) {
                if ($account->system_key !== null) {
                    throw new BusinessRuleViolation('ACCOUNT_SYSTEM', 'A system account cannot change its type.');
                }
                if ($this->hasLines($account->id) || Account::query()->where('parent_id', $account->id)->exists()) {
                    throw new BusinessRuleViolation('ACCOUNT_IN_USE', 'An account with journal lines or sub-accounts cannot change its type.');
                }
            }
            if ($account->system_key !== null && array_key_exists('is_active', $data) && ! $data['is_active']) {
                throw new BusinessRuleViolation('ACCOUNT_SYSTEM', 'A system account cannot be deactivated.');
            }

            if (isset($data['code']) && Account::query()->where('organization_id', $organizationId)->where('code', $data['code'])
                ->when($account->exists, fn ($q) => $q->whereKeyNot($account->id))->exists()) {
                throw ValidationException::withMessages(['code' => ['This code is already used by another account.']]);
            }

            $this->assertMoney($account, $data, $type);
            $data = $this->statementGroup($account, $data, $type);

            $parentId = array_key_exists('parent_id', $data) ? $data['parent_id'] : $account->parent_id;
            if ($parentId !== null) {
                $this->assertParent($organizationId, $account, $parentId, $type);
            }

            foreach (self::BANK_FIELDS as $field) {
                if (array_key_exists($field, $data)) {
                    $data[$field] = trim((string) $data[$field]) === '' ? null : trim((string) $data[$field]);
                }
            }
            $account->fill(array_intersect_key($data, array_flip(['code', 'name', 'is_active', 'is_money', 'statement_group', ...self::BANK_FIELDS])) + ['type' => $type, 'parent_id' => $parentId]);
            $account->save();

            $this->audit->record($old === [] ? 'accounting.account_created' : 'accounting.account_updated', $account,
                old: $old, new: self::audited($account));

            return $account;
        });
    }

    /**
     * @throws BusinessRuleViolation ACCOUNT_SYSTEM, ACCOUNT_IN_USE
     */
    public function delete(Account $account): void
    {
        if ($account->system_key !== null) {
            throw new BusinessRuleViolation('ACCOUNT_SYSTEM', 'System accounts cannot be deleted.');
        }

        DB::transaction(function () use ($account) {
            Account::query()->whereKey($account->id)->lockForUpdate()->first();
            if ($this->mappedPurposes($account->id) !== []) {
                throw new BusinessRuleViolation('ACCOUNT_MAPPED', 'This account is used in account mapping; map those purposes to another account first.');
            }
            if ($this->hasLines($account->id) || Account::query()->where('parent_id', $account->id)->exists()) {
                throw new BusinessRuleViolation('ACCOUNT_IN_USE', 'An account with journal lines or sub-accounts cannot be deleted; deactivate it instead.');
            }
            $this->audit->record('accounting.account_deleted', $account, old: $account->only(['code', 'name', 'type']));
            $account->delete();
        });
    }

    private const BANK_FIELDS = ['bank_name', 'account_number', 'bank_branch'];

    /**
     * ACC3b: a statement group must suit the account's type; a type change drops a stored group
     * that no longer fits (the account then takes its new type's default).
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function statementGroup(Account $account, array $data, string $type): array
    {
        if (array_key_exists('statement_group', $data)) {
            if ($data['statement_group'] !== null && ! StatementGroup::fits($type, (string) $data['statement_group'])) {
                throw ValidationException::withMessages(['statement_group' => ['Choose a statement group of this account\'s type.']]);
            }
        } elseif ($account->statement_group !== null && ! StatementGroup::fits($type, $account->statement_group)) {
            $data['statement_group'] = null;
        }

        return $data;
    }

    /**
     * ACC3a: an account that posting purposes are mapped to stays usable for them: active, of
     * the same type, and a money account while a money purpose uses it.
     *
     * @param  array<string, mixed>  $data
     *
     * @throws BusinessRuleViolation ACCOUNT_MAPPED
     */
    private function assertMappingKept(Account $account, array $data, string $type): void
    {
        $purposes = $this->mappedPurposes($account->id);
        if ($purposes === []) {
            return;
        }
        $deactivated = array_key_exists('is_active', $data) && ! $data['is_active'];
        $unmoneyed = array_key_exists('is_money', $data) && ! $data['is_money'] && array_intersect($purposes, SystemAccount::MONEY_PURPOSES) !== [];
        if ($deactivated || $type !== $account->type || $unmoneyed) {
            throw new BusinessRuleViolation('ACCOUNT_MAPPED', 'This account is used in account mapping; map those purposes to another account first.');
        }
    }

    /** @return list<string> the purposes mapped to the account */
    private function mappedPurposes(string $accountId): array
    {
        return DB::table('account_mappings')->where('account_id', $accountId)->distinct()->pluck('purpose')->all();
    }

    /**
     * Money accounts and bank details are for asset accounts; a default-chart money account stays one.
     *
     * @param  array<string, mixed>  $data
     *
     * @throws BusinessRuleViolation ACCOUNT_SYSTEM
     */
    private function assertMoney(Account $account, array $data, string $type): void
    {
        $isMoney = (bool) ($data['is_money'] ?? $account->is_money ?? false);
        if (! $isMoney && in_array($account->system_key, SystemAccount::MONEY, true)) {
            throw new BusinessRuleViolation('ACCOUNT_SYSTEM', 'This system account holds money and stays a money account.');
        }

        $hasBankDetails = false;
        foreach (self::BANK_FIELDS as $field) {
            $hasBankDetails = $hasBankDetails || trim((string) ($data[$field] ?? $account->{$field} ?? '')) !== '';
        }
        if (($isMoney || $hasBankDetails) && $type !== AccountType::ASSET) {
            throw ValidationException::withMessages(['is_money' => ['Only asset accounts can be money accounts or carry bank details.']]);
        }
    }

    /** @return array<string, mixed> */
    private static function audited(Account $account): array
    {
        return $account->only(['code', 'name', 'type', 'parent_id', 'is_active', 'is_money', 'bank_name', 'bank_branch', 'statement_group'])
            + ['account_number' => Account::maskNumber($account->account_number)];
    }

    private function hasLines(string $accountId): bool
    {
        return DB::table('journal_lines')->where('account_id', $accountId)->exists();
    }

    private function assertParent(string $organizationId, Account $account, string $parentId, string $type): void
    {
        $parent = Account::query()->where('organization_id', $organizationId)->find($parentId);
        if ($parent === null || $parent->type !== $type) {
            throw ValidationException::withMessages(['parent_id' => ['The parent must be an account of the same type.']]);
        }

        // Walk up from the parent: reaching the account itself would make a cycle.
        for ($id = $parent->id, $depth = 0; $id !== null && $depth < 50; $depth++) {
            if ($account->exists && $id === $account->id) {
                throw ValidationException::withMessages(['parent_id' => ['An account cannot be placed under itself or its sub-accounts.']]);
            }
            $id = Account::query()->whereKey($id)->value('parent_id');
        }
    }
}
