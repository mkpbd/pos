<?php

namespace App\Modules\Loyalty\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerListFigures;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyAccount;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyTier;
use Illuminate\Database\Eloquent\Builder;

/**
 * CU1: the loyalty tier filter of the customer list. A customer's tier is the highest whose
 * `min_points` their lifetime earned points reach (no loyalty account = 0 points), so `tier` (a
 * tier's `min_points`: tiers are saved whole, so their ids change) keeps customers from that tier's minimum up to the next tier's. An unknown tier keeps nobody.
 */
class LoyaltyCustomerListFigures implements CustomerListFigures
{
    public function columns(): array
    {
        return [];
    }

    public function filter(Builder $customers, array $filters): void
    {
        if (! isset($filters['tier'])) {
            return;
        }
        $tier = LoyaltyTier::query()->where('min_points', (int) $filters['tier'])->first();
        if ($tier === null) {
            $customers->whereRaw('false');

            return;
        }
        $next = LoyaltyTier::query()->where('min_points', '>', $tier->min_points)->min('min_points');
        $earned = LoyaltyAccount::query()->whereColumn('loyalty_accounts.customer_id', 'customers.id')->select('loyalty_accounts.lifetime_earned')->toBase();
        $expression = 'coalesce(('.$earned->toSql().'), 0)';

        $customers->whereRaw("{$expression} >= ?", [...$earned->getBindings(), (int) $tier->min_points]);
        if ($next !== null) {
            $customers->whereRaw("{$expression} < ?", [...$earned->getBindings(), (int) $next]);
        }
    }
}
