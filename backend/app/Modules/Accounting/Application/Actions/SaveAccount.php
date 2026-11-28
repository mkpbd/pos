<?php

namespace App\Modules\Accounting\Application\Actions;

use App\Modules\Accounting\Application\Services\AccountingSettings;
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
 * non-system accounts only.
 */
class SaveAccount
{
    public function __construct(
        private readonly AccountingSettings $settings,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{code?: string, name?: string, type?: string, parent_id?: ?string, is_active?: bool}  $data
     *
     * @throws BusinessRuleViolation ACCOUNT_SYSTEM, ACCOUNT_IN_USE
     */
    public function __invoke(string $organizationId, ?Account $account, array $data): Account
    {
        $this->settings->get($organizationId);

        return DB::transaction(function () use ($organizationId, $account, $data) {
            $old = $account?->only(['code', 'name', 'type', 'parent_id', 'is_active']) ?? [];
            $account ??= new Account(['organization_id' => $organizationId, 'is_active' => true]);
            $type = $data['type'] ?? $account->type;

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

            $parentId = array_key_exists('parent_id', $data) ? $data['parent_id'] : $account->parent_id;
            if ($parentId !== null) {
                $this->assertParent($organizationId, $account, $parentId, $type);
            }

            $account->fill(array_intersect_key($data, array_flip(['code', 'name', 'is_active'])) + ['type' => $type, 'parent_id' => $parentId]);
            $account->save();

            $this->audit->record($old === [] ? 'accounting.account_created' : 'accounting.account_updated', $account,
                old: $old, new: $account->only(['code', 'name', 'type', 'parent_id', 'is_active']));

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
            if ($this->hasLines($account->id) || Account::query()->where('parent_id', $account->id)->exists()) {
                throw new BusinessRuleViolation('ACCOUNT_IN_USE', 'An account with journal lines or sub-accounts cannot be deleted; deactivate it instead.');
            }
            $this->audit->record('accounting.account_deleted', $account, old: $account->only(['code', 'name', 'type']));
            $account->delete();
        });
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
