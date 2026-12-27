<?php

namespace App\Modules\Customers\Application\Services;

use App\Modules\Customers\Application\Contracts\CustomerOnlineAccounts;
use Illuminate\Database\Query\Builder;

/**
 * Default while the CustomerAccounts module is not installed.
 */
class NoOnlineAccounts implements CustomerOnlineAccounts
{
    public function forCustomer(string $customerId): ?array
    {
        return null;
    }

    public function accountId(string $customerId): ?string
    {
        return null;
    }

    public function contacts(): ?Builder
    {
        return null;
    }
}
