<?php

namespace App\Modules\Loyalty\Application\Services;

use App\Modules\Loyalty\Infrastructure\Models\LoyaltyAccount;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyTransaction;
use Carbon\CarbonImmutable;

/**
 * LOY2: which points have expired. Points are spent oldest first, so the points still unspent
 * from before a cut-off are the credits booked before it minus everything ever debited
 * (redemptions, reversals, earlier expiries); never more than the balance.
 */
class PointsExpiry
{
    /**
     * Points credited before $cutoff that are still on the account (0 when none).
     */
    public function expirable(string $customerId, CarbonImmutable $cutoff): int
    {
        $balance = (int) (LoyaltyAccount::query()->where('customer_id', $customerId)->value('balance') ?? 0);
        if ($balance <= 0) {
            return 0;
        }
        $credits = (int) LoyaltyTransaction::query()->where('customer_id', $customerId)->where('points', '>', 0)->where('created_at', '<', $cutoff)->sum('points');
        $debits = -(int) LoyaltyTransaction::query()->where('customer_id', $customerId)->where('points', '<', 0)->sum('points');

        return max(0, min($balance, $credits - $debits));
    }

    /**
     * The cut-off for $months-old points at $now.
     */
    public static function cutoff(CarbonImmutable $now, int $months): CarbonImmutable
    {
        return $now->subMonthsNoOverflow($months);
    }
}
