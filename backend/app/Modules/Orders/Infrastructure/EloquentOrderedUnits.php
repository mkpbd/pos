<?php

namespace App\Modules\Orders\Infrastructure;

use App\Modules\Orders\Application\Contracts\OrderedUnits;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Domain\PaymentStatus;
use App\Modules\Orders\Domain\ReturnStatus;
use App\Modules\Orders\Domain\ShipmentStatus;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use DateTimeInterface;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class EloquentOrderedUnits implements OrderedUnits
{
    public function byProduct(string $organizationId, DateTimeInterface $since): array
    {
        $ordered = DB::table('order_lines as l')->where('l.organization_id', $organizationId);
        $returned = DB::table('order_return_lines as rl')
            ->join('order_returns as r', 'r.id', '=', 'rl.return_id')
            ->join('order_lines as l', 'l.id', '=', 'rl.order_line_id')
            ->where('rl.organization_id', $organizationId)
            ->whereIn('r.status', [ReturnStatus::Received->value, ReturnStatus::Refunded->value]);

        $units = [];
        foreach ($this->sums($ordered, 'l.quantity', $since) as $row) {
            $units[(string) $row->product_id] = ['recent' => Decimal::round((string) $row->recent, 3), 'total' => Decimal::round((string) $row->total, 3)];
        }
        foreach ($this->sums($returned, 'rl.quantity', $since) as $row) {
            $sold = $units[(string) $row->product_id];
            $units[(string) $row->product_id] = [
                'recent' => Decimal::sub($sold['recent'], (string) $row->recent, 3),
                'total' => Decimal::sub($sold['total'], (string) $row->total, 3),
            ];
        }

        return $units;
    }

    /**
     * @return iterable<object{product_id: string, recent: string, total: string}>
     */
    private function sums(Builder $lines, string $quantity, DateTimeInterface $since): iterable
    {
        return $lines
            ->join('orders as o', 'o.id', '=', 'l.order_id')
            ->whereIn('o.status', array_map(fn (OrderStatus $s) => $s->value, EloquentOrderBaskets::COUNTED))
            ->where('o.payment_status', '!=', PaymentStatus::Refunded->value)
            // A parcel back at the shop was not sold, though its order stays "shipped" until staff cancel it.
            ->whereNotExists(fn (Builder $q) => $q->from('shipments as sh')->whereColumn('sh.order_id', 'o.id')->where('sh.status', ShipmentStatus::Returned->value))
            ->groupBy('l.product_id')
            ->select('l.product_id')
            ->selectRaw("sum({$quantity}) as total, coalesce(sum(case when o.placed_at >= ? then {$quantity} end), 0) as recent", [$since])
            ->get();
    }
}
