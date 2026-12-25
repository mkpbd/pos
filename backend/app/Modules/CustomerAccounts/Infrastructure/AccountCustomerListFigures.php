<?php

namespace App\Modules\CustomerAccounts\Infrastructure;

use App\Modules\CustomerAccounts\Infrastructure\Models\CustomerAccount;
use App\Modules\Customers\Application\Contracts\CustomerListFigures;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/** CU1: whether the customer has an online store account (`has_online_account`). */
class AccountCustomerListFigures implements CustomerListFigures
{
    public function columns(): array
    {
        $account = CustomerAccount::query()->whereColumn('customer_accounts.customer_id', 'customers.id')->select('customer_accounts.id')->toBase();

        return [
            'has_online_account' => DB::query()->selectRaw('exists('.$account->toSql().')', $account->getBindings()),
        ];
    }

    public function filter(Builder $customers, array $filters): void {}
}
