<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\StockChange;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Infrastructure\Models\CodRemittanceLine;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderPromotion;
use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Promotions\Application\Contracts\PromotionRedemptions;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Deletes a web order for good.
 *
 * WO1 (deleteClean, used by the bulk delete): only a clean cancelled order — no money taken or
 * refunded, no parcel, COD remittance, return, coupon or promotion — else 409 ORDER_HAS_HISTORY.
 *
 * WD1 (delete): any order, whatever its status or history. An order that is not clean is deleted
 * only when the person typed its number (`confirm_number`, 422 otherwise). In one transaction:
 * - stock the order still holds (its batch allocations less what returns put back; none once
 *   cancelled) goes back to the same batches at the same cost when `restock` (default: unless
 *   shipped or delivered), reference `online_order_deletion`;
 * - coupon and promotion uses not yet given back are released, as a cancel does;
 * - its own rows go: lines and their batch allocations, address, status history, edits, payment
 *   claims, staff notes, promotions, the parcel and its tracking events, and its returns (lines,
 *   restock rows, history, notes);
 * - records of the books stay and only lose their link: COD remittance lines (keeping the order
 *   number and amount), loyalty points, coupon uses, reviews. Payments, stock movements,
 *   journals and the remittance's fee expense never pointed at the order by key and stay.
 *
 * The append-only triggers let these deletes and unlinks through only under
 * `pos.order_purge = 'on'` (SET LOCAL, this transaction). The audit log keeps what the order was.
 */
class DeleteOrderPermanently
{
    /** PostgreSQL restrict_violation (RESTRICT keys) and foreign_key_violation (NO ACTION keys). */
    private const REFUSED = ['23001', '23503'];

    /** The kind of record that keeps an order, by the table whose foreign key refused the delete. */
    private const REASONS = [
        'loyalty' => ['loyalty_transactions'],
        'promotions' => ['promotion_redemptions', 'order_promotions'],
        'reviews' => ['reviews'],
        'shipment' => ['shipments'],
        'remittance' => ['cod_remittance_lines'],
        'returns' => ['order_returns', 'order_return_lines'],
    ];

    /** CT3: why a delivered order on account is not deleted. */
    private const OWED = 'on_account';

    /** Statuses whose stock left with the customer: not put back unless asked. */
    private const GONE = [OrderStatus::Shipped, OrderStatus::Delivered];

    public function __construct(
        private readonly AuditTrail $audit,
        private readonly StockLedger $stock,
        private readonly PromotionRedemptions $redemptions,
    ) {}

    /**
     * WD1: any order. `$restock` null = the default (put back unless shipped or delivered).
     *
     * @return array{restocked: bool} whether stock was put back
     *
     * @throws ValidationException confirm_number, when the order is not clean and its number was not typed
     */
    public function delete(Order $order, string $actorId, ?bool $restock = null, ?string $confirmNumber = null): array
    {
        return DB::transaction(function () use ($order, $actorId, $restock, $confirmNumber) {
            $locked = $this->lock($order);
            if (self::rules($locked) !== null && mb_strtoupper(trim((string) $confirmNumber)) !== mb_strtoupper($locked->number)) {
                throw ValidationException::withMessages(['confirm_number' => ["Type {$locked->number} to delete this order."]]);
            }

            if (self::owed($locked)) {
                throw self::refused($locked, self::OWED);
            }

            return $this->purge($locked, $actorId, $restock ?? self::restockByDefault($locked));
        });
    }

    /** WO1 / WO4: a clean cancelled order only (409 ORDER_HAS_HISTORY otherwise). */
    public function deleteClean(Order $order, string $actorId): void
    {
        DB::transaction(function () use ($order, $actorId) {
            $locked = $this->lock($order);
            $reason = self::rules($locked);
            if ($reason !== null) {
                throw self::refused($locked, $reason);
            }
            $this->purge($locked, $actorId, false);
        });
    }

    /**
     * What a delete would do, asked before the person confirms (WD1): `deletable` (false only
     * when some other record still refuses it: `reason`), `clean` (a cancelled order with
     * nothing behind it: one plain confirmation), `history` (what is behind it: money,
     * shipment, remittance, returns, promotions, loyalty, reviews), `holds_stock` and
     * `restock` (the default), `paid_total`, `refunded_total` and the COD remittance number.
     * The same deletes run and are rolled back.
     *
     * @return array<string, mixed>
     */
    public function check(Order $order): array
    {
        DB::beginTransaction();
        try {
            $locked = $this->lock($order);
            $impact = [
                'clean' => self::rules($locked) === null,
                'status' => $locked->status->value,
                'history' => $this->history($locked),
                'holds_stock' => $this->heldStock($locked) !== [],
                'restock' => self::restockByDefault($locked),
                'paid_total' => (string) $locked->paid_total,
                'refunded_total' => (string) $locked->refunded_total,
                'remittance' => DB::table('cod_remittance_lines as l')->join('cod_remittances as r', 'r.id', '=', 'l.remittance_id')
                    ->where('l.order_id', $locked->id)->value('r.number'),
            ];
            try {
                $this->removeRows($locked);
                $reason = self::owed($locked) ? self::OWED : null;
            } catch (QueryException $e) {
                $reason = $this->reason($e);
            }

            return ['deletable' => $reason === null, 'reason' => $reason] + $impact;
        } finally {
            DB::rollBack();
        }
    }

    /**
     * Why the order is not clean — not_cancelled, money, shipment, remittance, returns or
     * promotions — or null for a clean cancelled one (cheap; the bulk delete and the one-click
     * confirmation go by it).
     */
    public static function rules(Order $order): ?string
    {
        return match (true) {
            $order->status !== OrderStatus::Cancelled => 'not_cancelled',
            ! Decimal::isZero((string) $order->paid_total) || ! Decimal::isZero((string) $order->refunded_total) => 'money',
            Shipment::query()->where('order_id', $order->id)->exists() => 'shipment',
            CodRemittanceLine::query()->where('order_id', $order->id)->exists() => 'remittance',
            OrderReturn::query()->where('order_id', $order->id)->exists() => 'returns',
            OrderPromotion::query()->where('order_id', $order->id)->exists() => 'promotions',
            default => null,
        };
    }

    /**
     * CT3: a delivered order on account is part of what its customer owes (or paid): it would
     * vanish from their dues and statement while the books keep it. Returned goods take it off.
     */
    private static function owed(Order $order): bool
    {
        return $order->isOnAccount() && $order->status === OrderStatus::Delivered;
    }

    private static function restockByDefault(Order $order): bool
    {
        return ! in_array($order->status, self::GONE, true);
    }

    /** @return array{restocked: bool} */
    private function purge(Order $locked, string $actorId, bool $restock): array
    {
        $held = $this->heldStock($locked);
        $restocked = $restock && $held !== [];
        $history = $this->history($locked);
        $snapshot = [
            'number' => $locked->number,
            'status' => $locked->status->value,
            'payment_status' => $locked->payment_status->value,
            'total' => (string) $locked->total,
            'paid_total' => (string) $locked->paid_total,
            'refunded_total' => (string) $locked->refunded_total,
            'contact_name' => $locked->contact_name,
            'contact_phone' => $locked->contact_phone,
            'placed_at' => $locked->placed_at?->format(DATE_ATOM),
            'history' => $history,
            'restocked' => $restocked,
            'deleted_by' => $actorId,
        ];

        if ($restocked) {
            $this->stock->post($held, new StockReference('online_order_deletion', $locked->id, $locked->number));
        }
        // Coupon and promotion uses go back, as on a cancel (released ones are skipped).
        $released = $locked->status === OrderStatus::Cancelled ? [] : $this->redemptions->release($locked->id);

        try {
            $this->removeRows($locked);
        } catch (QueryException $e) {
            throw self::refused($locked, $this->reason($e));
        }

        $this->audit->record('web_order.deleted', $locked, old: $snapshot, context: $released === [] ? [] : ['released_promotions' => $released]);

        return ['restocked' => $restocked];
    }

    /**
     * The stock the order still holds, as inbound changes back to the batches it left from:
     * each allocation less what its returns put back. None once cancelled (the cancel put it back).
     *
     * @return list<StockChange>
     */
    private function heldStock(Order $order): array
    {
        if (in_array($order->status, [OrderStatus::Cancelled, OrderStatus::Failed], true)) {
            return [];
        }
        $rows = DB::table('order_line_stock as s')->join('order_lines as l', 'l.id', '=', 's.order_line_id')
            ->where('l.order_id', $order->id)
            ->orderBy('s.id')
            ->get(['s.id', 'l.variant_id', 's.batch_id', 's.quantity', 's.unit_cost']);
        if ($rows->isEmpty()) {
            return [];
        }
        $returned = DB::table('order_return_line_stock')->whereIn('order_line_stock_id', $rows->pluck('id')->all())
            ->groupBy('order_line_stock_id')->selectRaw('order_line_stock_id, sum(quantity) as quantity')
            ->pluck('quantity', 'order_line_stock_id');

        $changes = [];
        foreach ($rows as $row) {
            $quantity = Decimal::sub((string) $row->quantity, (string) ($returned[$row->id] ?? '0'), 3);
            if (Decimal::compare($quantity, '0') > 0) {
                $changes[] = new StockChange($order->store_id, $row->variant_id, $row->batch_id, MovementType::OnlineOrderCancel, $quantity, (string) $row->unit_cost);
            }
        }

        return $changes;
    }

    /** @return list<string> what is behind the order besides its own rows */
    private function history(Order $order): array
    {
        $lineIds = DB::table('order_lines')->where('order_id', $order->id)->pluck('id')->all();

        return array_keys(array_filter([
            'money' => ! Decimal::isZero((string) $order->paid_total) || ! Decimal::isZero((string) $order->refunded_total),
            'shipment' => Shipment::query()->where('order_id', $order->id)->exists(),
            'remittance' => CodRemittanceLine::query()->where('order_id', $order->id)->exists(),
            'returns' => OrderReturn::query()->where('order_id', $order->id)->exists(),
            'promotions' => OrderPromotion::query()->where('order_id', $order->id)->exists()
                || DB::table('promotion_redemptions')->where('order_id', $order->id)->exists(),
            'loyalty' => DB::table('loyalty_transactions')->where('order_id', $order->id)->exists(),
            'reviews' => $lineIds !== [] && DB::table('reviews')->whereIn('order_line_id', $lineIds)->exists(),
        ]));
    }

    private function lock(Order $order): Order
    {
        /** @var Order */
        return Order::query()->whereKey($order->getKey())->lockForUpdate()->firstOrFail();
    }

    private function removeRows(Order $locked): void
    {
        DB::statement("SET LOCAL pos.order_purge = 'on'");
        $lineIds = DB::table('order_lines')->where('order_id', $locked->id)->pluck('id')->all();

        // Records of the books lose their link and stay.
        DB::table('cod_remittance_lines')->where('order_id', $locked->id)->update(['order_id' => null]);
        DB::table('loyalty_transactions')->where('order_id', $locked->id)->update(['order_id' => null]);
        DB::table('promotion_redemptions')->where('order_id', $locked->id)->update(['order_id' => null]);
        if ($lineIds !== []) {
            DB::table('reviews')->whereIn('order_line_id', $lineIds)->update(['order_line_id' => null]);
        }

        // Returns, then the parcel, then the order's own rows.
        $returnIds = DB::table('order_returns')->where('order_id', $locked->id)->pluck('id')->all();
        if ($returnIds !== []) {
            $returnLineIds = DB::table('order_return_lines')->whereIn('return_id', $returnIds)->pluck('id')->all();
            if ($returnLineIds !== []) {
                DB::table('order_return_line_stock')->whereIn('return_line_id', $returnLineIds)->delete();
            }
            DB::table('order_return_lines')->whereIn('return_id', $returnIds)->delete();
            DB::table('order_return_history')->whereIn('return_id', $returnIds)->delete();
            DB::table('order_return_notes')->whereIn('order_return_id', $returnIds)->delete();
            DB::table('order_returns')->whereIn('id', $returnIds)->delete();
        }
        $shipmentIds = DB::table('shipments')->where('order_id', $locked->id)->pluck('id')->all();
        if ($shipmentIds !== []) {
            DB::table('shipment_events')->whereIn('shipment_id', $shipmentIds)->delete();
            DB::table('shipments')->whereIn('id', $shipmentIds)->delete();
        }
        if ($lineIds !== []) {
            DB::table('order_line_stock')->whereIn('order_line_id', $lineIds)->delete();
        }
        DB::table('order_lines')->where('order_id', $locked->id)->delete();
        foreach (['order_addresses', 'order_status_history', 'order_edits', 'order_payment_claims', 'order_notes', 'order_promotions'] as $table) {
            DB::table($table)->where('order_id', $locked->id)->delete();
        }
        DB::table('orders')->where('id', $locked->id)->delete();
        DB::statement("SET LOCAL pos.order_purge = 'off'");
    }

    private static function refused(Order $order, string $reason): BusinessRuleViolation
    {
        return new BusinessRuleViolation(
            'ORDER_HAS_HISTORY',
            match ($reason) {
                'not_cancelled' => "{$order->number} is not cancelled; cancel it first.",
                self::OWED => "{$order->number} was sold on account and is part of what its customer owes, so it cannot be deleted for good.",
                default => "{$order->number} has payments, a parcel, a return, points or a coupon behind it, so it cannot be deleted for good.",
            },
            details: ['reason' => $reason],
            status: 409,
        );
    }

    /** The reason a refused delete gives; any other database error is rethrown. */
    private function reason(QueryException $e): string
    {
        if (! in_array((string) $e->getCode(), self::REFUSED, true)) {
            throw $e;
        }
        if (preg_match('/foreign key constraint "[^"]+" on table "([^"]+)"/', $e->getMessage(), $m) === 1) {
            foreach (self::REASONS as $reason => $tables) {
                if (in_array($m[1], $tables, true)) {
                    return $reason;
                }
            }
        }

        return 'other';
    }
}
