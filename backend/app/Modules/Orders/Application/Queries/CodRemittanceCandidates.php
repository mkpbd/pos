<?php

namespace App\Modules\Orders\Application\Queries;

use App\Modules\Orders\Application\Actions\RecordCodRemittance;
use App\Modules\Orders\Domain\OrderPaymentMethod;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Domain\PaymentStatus;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Shared\Domain\ValueObjects\Money;
use App\Modules\Shipping\Application\Contracts\CourierDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * CR1: the cash couriers still hold — delivered cash-on-delivery orders not yet paid — per
 * courier, as the full list of one courier's orders, and a statement's order / tracking
 * numbers checked against the same rules as recording a remittance. Read-only; every query
 * is limited to the caller's branches (WS-01), and amounts are what is still due
 * (total − paid_total, BD1c), as the remittance books them.
 */
class CodRemittanceCandidates
{
    /** At most this many of one courier's orders are listed at once. */
    public const LIMIT = 1000;

    public function __construct(private readonly CourierDirectory $couriers) {}

    /**
     * @param  list<string>|null  $branches
     * @return list<array{courier: array{id: string, name: ?string}, order_count: int, amount: string, oldest_delivered_at: ?string}>
     */
    public function outstanding(?array $branches): array
    {
        $groups = self::unremitted(Order::query()->inBranches($branches))
            ->join('shipments', 'shipments.order_id', '=', 'orders.id')
            ->whereNotNull('shipments.courier_id')
            ->toBase()
            ->select('shipments.courier_id')
            ->selectRaw('count(*) as order_count, cast(coalesce(sum(orders.total - orders.paid_total), 0) as numeric(18, 2)) as amount, min(orders.delivered_at) as oldest_delivered_at')
            ->groupBy('shipments.courier_id')
            ->get();
        $names = $this->couriers->summaries($groups->pluck('courier_id')->all());

        return $groups
            ->map(fn (object $g) => [
                'courier' => ['id' => (string) $g->courier_id, 'name' => $names[$g->courier_id]['name'] ?? null],
                'order_count' => (int) $g->order_count,
                'amount' => (string) $g->amount,
                'oldest_delivered_at' => $g->oldest_delivered_at === null ? null : CarbonImmutable::parse($g->oldest_delivered_at)->toIso8601String(),
            ])
            ->sortByDesc(fn (array $g) => $g['amount'])
            ->values()
            ->all();
    }

    /**
     * One courier's delivered COD orders still to be paid, oldest delivery first.
     *
     * @param  list<string>|null  $branches
     * @return array{orders: list<array<string, mixed>>, total: int, truncated: bool}
     */
    public function forCourier(string $courierId, ?array $branches): array
    {
        $query = self::unremitted(Order::query()->inBranches($branches))
            ->whereHas('shipment', fn (Builder $s) => $s->where('courier_id', $courierId));
        $total = (clone $query)->count();
        $orders = $query
            ->with('shipment:id,order_id,courier_id,tracking_number,delivered_at')
            ->orderByRaw('delivered_at asc nulls last')
            ->orderBy('number')
            ->limit(self::LIMIT)
            ->get(['id', 'number', 'placed_at', 'delivered_at', 'contact_name', 'contact_phone', 'total', 'paid_total', 'currency', 'payment_status']);

        return [
            'orders' => $orders->map(fn (Order $o) => [
                'id' => $o->id,
                'number' => $o->number,
                'placed_at' => $o->placed_at->toIso8601String(),
                'delivered_at' => ($o->delivered_at ?? $o->shipment?->delivered_at)?->toIso8601String(),
                'contact_name' => $o->contact_name,
                'contact_phone' => $o->contact_phone,
                'tracking_number' => $o->shipment?->tracking_number,
                'total' => (string) $o->total,
                'paid_total' => (string) $o->paid_total,
                'amount' => self::due($o),
                'currency' => $o->currency,
            ])->values()->all(),
            'total' => $total,
            'truncated' => $total > self::LIMIT,
        ];
    }

    /**
     * Each value of a courier's statement — an order number or a tracking number, any case —
     * with the order it names and whether that order can be in this courier's remittance
     * (`ok`) or why not (the reasons of REMITTANCE_INVALID). Blank and repeated values are
     * dropped; a value that names no order of the caller's branches is `not_found`.
     *
     * @param  list<string>  $values
     * @param  list<string>|null  $branches
     * @return list<array{value: string, order_id: ?string, number: ?string, amount: ?string, reason: string}>
     */
    public function lookup(string $courierId, array $values, ?array $branches): array
    {
        $values = array_values(array_unique(array_filter(array_map(fn (string $v) => trim($v), $values), fn (string $v) => $v !== '')));
        if ($values === []) {
            return [];
        }
        $upper = array_map(fn (string $v) => mb_strtoupper($v), $values);

        $byNumber = Order::query()->inBranches($branches)->whereIn(DB::raw('upper(number)'), $upper)->get()->keyBy(fn (Order $o) => mb_strtoupper($o->number));
        $shipments = Shipment::query()
            ->whereIn(DB::raw('upper(tracking_number)'), $upper)
            ->get(['id', 'order_id', 'courier_id', 'tracking_number']);
        $byTrackingOrder = Order::query()->inBranches($branches)->whereIn('id', $shipments->pluck('order_id')->all())->get()->keyBy('id');
        $byTracking = [];
        foreach ($shipments as $s) {
            if ($byTrackingOrder->has($s->order_id)) {
                $byTracking[mb_strtoupper((string) $s->tracking_number)] = $byTrackingOrder->get($s->order_id);
            }
        }
        $orders = $byNumber->values()->merge(array_values($byTracking));
        $couriersOf = Shipment::query()->whereIn('order_id', $orders->pluck('id')->unique()->all())->pluck('courier_id', 'order_id');

        $out = [];
        foreach ($values as $i => $value) {
            /** @var Order|null $order */
            $order = $byNumber->get($upper[$i]) ?? ($byTracking[$upper[$i]] ?? null);
            $reason = RecordCodRemittance::refusal($order, $order === null ? null : ($couriersOf[$order->id] ?? null), $courierId) ?? 'ok';
            $out[] = [
                'value' => $value,
                'order_id' => $order?->id,
                'number' => $order?->number,
                'amount' => $order === null ? null : self::due($order),
                'reason' => $reason,
            ];
        }

        return $out;
    }

    /**
     * Delivered cash-on-delivery orders that still owe money, as the web orders list's
     * `cod_unremitted` filter.
     *
     * @param  Builder<Order>  $query
     * @return Builder<Order>
     */
    public static function unremitted(Builder $query): Builder
    {
        return $query
            ->where($query->qualifyColumn('payment_method'), OrderPaymentMethod::CashOnDelivery->value)
            ->where($query->qualifyColumn('status'), OrderStatus::Delivered->value)
            ->whereIn($query->qualifyColumn('payment_status'), [PaymentStatus::Unpaid->value, PaymentStatus::PartiallyPaid->value]);
    }

    private static function due(Order $order): string
    {
        return Money::of((string) $order->total, $order->currency)->minus(Money::of((string) $order->paid_total, $order->currency))->amount();
    }
}
