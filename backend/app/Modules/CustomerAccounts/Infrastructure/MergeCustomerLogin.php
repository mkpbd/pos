<?php

namespace App\Modules\CustomerAccounts\Infrastructure;

use App\Modules\CustomerAccounts\Domain\AccountStatus;
use App\Modules\CustomerAccounts\Infrastructure\Models\CustomerAccount;
use App\Modules\Customers\Application\Contracts\CustomerMergeStep;

/**
 * CU1c: the online store sign-in of a merged customer. A customer has at most one.
 *
 * - Only the duplicate signs in online: its account moves and keeps working.
 * - Both do: the kept customer's account stays, and takes over what it lacks — an e-mail address
 *   (with the password, when it has none) or a mobile number proven by SMS. The other account is
 *   disabled and stays with the archived duplicate.
 */
class MergeCustomerLogin implements CustomerMergeStep
{
    public function tables(): array
    {
        return ['customer_accounts'];
    }

    public function counts(string $fromId): array
    {
        return ['customer_accounts' => CustomerAccount::query()->where('customer_id', $fromId)->count()];
    }

    public function lock(array $customerIds): void
    {
        CustomerAccount::query()->whereIn('customer_id', $customerIds)->orderBy('customer_id')->lockForUpdate()->get(['id']);
    }

    public function merge(string $fromId, string $intoId): void
    {
        $from = CustomerAccount::query()->where('customer_id', $fromId)->first();
        if ($from === null) {
            return;
        }
        $into = CustomerAccount::query()->where('customer_id', $intoId)->first();
        if ($into === null) {
            $from->forceFill(['customer_id' => $intoId])->save();

            return;
        }

        $taken = [];
        if ($into->email === null && $from->email !== null) {
            $taken += ['email' => $from->email, 'email_verified_at' => $from->email_verified_at];
            if ($into->password === null && $from->password !== null) {
                $taken['password'] = $from->password;
            }
        }
        if ($into->phone_verified_at === null && $from->phone_verified_at !== null) {
            $taken += ['phone' => $from->phone, 'phone_verified_at' => $from->phone_verified_at];
        } elseif ($into->phone === null && $from->phone !== null) {
            $taken['phone'] = $from->phone;
        }

        // First released there: an address and a proven number belong to one account at a time.
        $from->forceFill(array_fill_keys(array_keys(array_diff_key($taken, ['password' => true])), null) + [
            'status' => AccountStatus::Disabled, 'remember_token' => null, 'email_verification_token_hash' => null,
        ])->save();
        if ($taken !== []) {
            // Not through the model: its password cast would check or hash the hash again.
            CustomerAccount::query()->whereKey($into->id)->update($taken);
        }
    }
}
