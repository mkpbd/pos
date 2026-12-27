<?php

namespace App\Modules\Customers\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerMergeStep;
use Illuminate\Support\Facades\DB;

/**
 * CU1c: the duplicate's address book. The kept customer's default addresses stay the defaults.
 */
class MergeCustomerAddresses implements CustomerMergeStep
{
    public function tables(): array
    {
        return ['customer_addresses'];
    }

    public function counts(string $fromId): array
    {
        return ['customer_addresses' => DB::table('customer_addresses')->where('customer_id', $fromId)->whereNull('deleted_at')->count()];
    }

    public function lock(array $customerIds): void {}

    public function merge(string $fromId, string $intoId): void
    {
        foreach (['is_default_shipping', 'is_default_billing'] as $flag) {
            if (DB::table('customer_addresses')->where('customer_id', $intoId)->whereNull('deleted_at')->where($flag, true)->exists()) {
                DB::table('customer_addresses')->where('customer_id', $fromId)->update([$flag => false]);
            }
        }
        DB::table('customer_addresses')->where('customer_id', $fromId)->update(['customer_id' => $intoId]);
    }
}
