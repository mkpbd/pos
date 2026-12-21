<?php

namespace App\Modules\Orders\Presentation\Http\Support;

use App\Modules\Orders\Infrastructure\Models\CodRemittance;
use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use App\Modules\Shared\Application\Contracts\TenantUser;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;

/**
 * WS-01: staff see and work on the web orders of their own branches only. An order counts
 * for the branch it is fulfilled from (the fulfilment store's, or a pickup order's pickup
 * point store's), as in the reports. Users who may access every branch see everything.
 * Another branch's order answers like an unknown one (404, or `NOT_FOUND` in bulk results).
 * Orders are filtered with Order::inBranches(); returns follow their order; a COD remittance
 * is visible when all of its orders are.
 */
final class OrderAccess
{
    /**
     * @return list<string>|null null = every branch
     */
    public static function branches(Request $request): ?array
    {
        $user = $request->user();

        return $user instanceof TenantUser ? $user->accessibleBranchIds() : [];
    }

    /**
     * @param  Builder<OrderReturn>  $query
     * @param  list<string>|null  $branches
     * @return Builder<OrderReturn>
     */
    public static function returns(Builder $query, ?array $branches): Builder
    {
        return $branches === null ? $query : $query->whereHas('order', fn (Builder $o) => $o->whereIn('branch_id', $branches));
    }

    /**
     * @param  Builder<CodRemittance>  $query
     * @param  list<string>|null  $branches
     * @return Builder<CodRemittance>
     */
    public static function remittances(Builder $query, ?array $branches): Builder
    {
        return $branches === null ? $query : $query->whereDoesntHave('lines.order', fn (Builder $o) => $o->whereNotIn('branch_id', $branches));
    }
}
