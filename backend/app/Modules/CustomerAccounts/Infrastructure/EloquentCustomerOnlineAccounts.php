<?php

namespace App\Modules\CustomerAccounts\Infrastructure;

use App\Modules\CustomerAccounts\Infrastructure\Models\CustomerAccount;
use App\Modules\Customers\Application\Contracts\CustomerOnlineAccounts;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class EloquentCustomerOnlineAccounts implements CustomerOnlineAccounts
{
    public function forCustomer(string $customerId): ?array
    {
        $account = CustomerAccount::query()->where('customer_id', $customerId)->first();

        return $account === null ? null : self::present($account);
    }

    public function accountId(string $customerId): ?string
    {
        $id = CustomerAccount::query()->where('customer_id', $customerId)->value('id');

        return $id === null ? null : (string) $id;
    }

    public function contacts(): Builder
    {
        return DB::table('customer_accounts')->select(['customer_id', 'phone', 'email']);
    }

    /**
     * @return array{email: ?string, email_verified_at: ?string, phone: ?string, phone_verified_at: ?string, last_login_at: ?string, status: string, created_at: ?string}
     */
    public static function present(CustomerAccount $account): array
    {
        return [
            'email' => $account->email,
            'email_verified_at' => $account->email_verified_at?->toIso8601String(),
            'phone' => $account->phone,
            'phone_verified_at' => $account->phone_verified_at?->toIso8601String(),
            'last_login_at' => $account->last_login_at?->toIso8601String(),
            'status' => $account->status->value,
            'created_at' => $account->created_at?->toIso8601String(),
        ];
    }
}
