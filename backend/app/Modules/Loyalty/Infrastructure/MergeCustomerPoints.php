<?php

namespace App\Modules\Loyalty\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerMergeStep;
use Illuminate\Support\Facades\DB;

/**
 * CU1c: points of a merged customer. The transactions move and the two accounts are added
 * together (balance and lifetime figures); the emptied account is removed.
 */
class MergeCustomerPoints implements CustomerMergeStep
{
    public function tables(): array
    {
        return ['loyalty_accounts', 'loyalty_transactions'];
    }

    public function counts(string $fromId): array
    {
        return ['loyalty_transactions' => DB::table('loyalty_transactions')->where('customer_id', $fromId)->count()];
    }

    public function lock(array $customerIds): void
    {
        DB::table('loyalty_accounts')->whereIn('customer_id', $customerIds)->orderBy('customer_id')->lockForUpdate()->get(['id']);
    }

    public function merge(string $fromId, string $intoId): void
    {
        DB::table('loyalty_transactions')->where('customer_id', $fromId)->update(['customer_id' => $intoId]);

        $from = DB::table('loyalty_accounts')->where('customer_id', $fromId)->first();
        if ($from === null) {
            return;
        }
        $added = DB::table('loyalty_accounts')->where('customer_id', $intoId)->incrementEach([
            'balance' => (int) $from->balance,
            'lifetime_earned' => (int) $from->lifetime_earned,
            'lifetime_redeemed' => (int) $from->lifetime_redeemed,
        ], ['updated_at' => now()]);
        if ($added === 0) {
            DB::table('loyalty_accounts')->where('id', $from->id)->update(['customer_id' => $intoId]);
        } else {
            DB::table('loyalty_accounts')->where('id', $from->id)->delete();
        }
    }
}
