<?php

namespace App\Modules\Loyalty\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerTimelineSource;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyTransaction;
use Carbon\CarbonImmutable;

/**
 * CU1b: points that moved on their own on a customer's timeline — birthday points, expiry,
 * adjustments. Points earned or spent on a sale or web order show on the Loyalty tab, not
 * twice on the timeline.
 */
class LoyaltyCustomerTimeline implements CustomerTimelineSource
{
    public function permissions(): array
    {
        return ['loyalty.view'];
    }

    public function events(Customer $customer, ?CarbonImmutable $before, int $limit, ?array $branchIds): array
    {
        return LoyaltyTransaction::query()
            ->where('customer_id', $customer->id)
            ->whereNull('sale_id')->whereNull('order_id')
            ->when($before, fn ($q) => $q->where('created_at', '<=', $before))
            ->orderByDesc('created_at')->limit($limit)->get()
            ->map(fn (LoyaltyTransaction $t) => [
                'type' => 'loyalty', 'at' => $t->created_at, 'id' => $t->id, 'kind' => $t->type, 'points' => $t->points,
                'number' => $t->source_number, 'text' => $t->notes, 'actor_id' => $t->created_by,
            ])->all();
    }
}
