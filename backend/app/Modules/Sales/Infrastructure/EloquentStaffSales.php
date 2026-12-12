<?php

namespace App\Modules\Sales\Infrastructure;

use App\Modules\Sales\Application\Contracts\StaffSales;
use App\Modules\Sales\Domain\ReturnStatus;
use App\Modules\Sales\Domain\SaleStatus;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use DateTimeInterface;
use Illuminate\Support\Facades\DB;

/**
 * HR3c: two grouped queries — completed sales by their seller (salesperson, else cashier) in the
 * period, and completed returns decided in the period by the seller of the returned sale.
 */
class EloquentStaffSales implements StaffSales
{
    public function netByUser(string $organizationId, array $userIds, DateTimeInterface $from, DateTimeInterface $to): array
    {
        if ($userIds === []) {
            return [];
        }
        $rows = [];
        $sales = DB::table('sales')
            ->selectRaw('COALESCE(sold_by_user_id, created_by) AS user_id, COUNT(*) AS sale_count, COALESCE(SUM(total - tax_total), 0) AS sales')
            ->where('organization_id', $organizationId)
            ->where('status', SaleStatus::Completed->value)
            ->where('sold_at', '>=', $from)
            ->where('sold_at', '<', $to)
            ->whereIn(DB::raw('COALESCE(sold_by_user_id, created_by)'), $userIds)
            ->groupBy('user_id')
            ->get();
        foreach ($sales as $row) {
            $rows[(string) $row->user_id] = ['sales' => Decimal::round((string) $row->sales, 2), 'sale_count' => (int) $row->sale_count, 'returns' => '0.00'];
        }
        $returns = DB::table('sale_returns AS r')
            ->join('sales AS s', 's.id', '=', 'r.sale_id')
            ->selectRaw('COALESCE(s.sold_by_user_id, s.created_by) AS user_id, COALESCE(SUM(r.total - r.tax_total), 0) AS returns')
            ->where('r.organization_id', $organizationId)
            ->where('r.status', ReturnStatus::Completed->value)
            ->where('r.decided_at', '>=', $from)
            ->where('r.decided_at', '<', $to)
            ->whereIn(DB::raw('COALESCE(s.sold_by_user_id, s.created_by)'), $userIds)
            ->groupBy('user_id')
            ->get();
        foreach ($returns as $row) {
            $id = (string) $row->user_id;
            $rows[$id] ??= ['sales' => '0.00', 'sale_count' => 0, 'returns' => '0.00'];
            $rows[$id]['returns'] = Decimal::round((string) $row->returns, 2);
        }

        return $rows;
    }
}
