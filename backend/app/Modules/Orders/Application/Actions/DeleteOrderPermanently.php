<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Orders\Domain\OrderStatus;
use App\Modules\Orders\Infrastructure\Models\CodRemittanceLine;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderPromotion;
use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * WO1: deletes a cancelled web order for good — a test or fake order. Only a clean one can go:
 * cancelled, no money taken or refunded, no parcel, COD remittance, return, coupon or promotion,
 * loyalty points or review. Anything else is part of the books and stays (409
 * ORDER_HAS_HISTORY with the reason). Its stock went back when it was cancelled; those stock
 * movements stay as history (with the order number).
 *
 * Its own rows go with it (lines and their batch allocations, address, status history, edits,
 * payment claims, staff notes) under `pos.order_purge = 'on'`, which the append-only triggers honour only
 * for DELETE and only inside this transaction. A cart that became the order forgets it (SET
 * NULL). The audit log keeps what the order was.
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

    public function __construct(private readonly AuditTrail $audit) {}

    public function delete(Order $order, string $actorId): void
    {
        DB::transaction(function () use ($order, $actorId) {
            $locked = $this->lock($order);
            $reason = $this->rules($locked);
            if ($reason !== null) {
                throw self::refused($locked, $reason);
            }
            $snapshot = [
                'number' => $locked->number,
                'status' => $locked->status->value,
                'total' => (string) $locked->total,
                'contact_name' => $locked->contact_name,
                'contact_phone' => $locked->contact_phone,
                'placed_at' => $locked->placed_at?->format(DATE_ATOM),
                'deleted_by' => $actorId,
            ];

            try {
                $this->removeRows($locked);
            } catch (QueryException $e) {
                throw self::refused($locked, $this->reason($e));
            }

            $this->audit->record('web_order.deleted', $locked, old: $snapshot);
        });
    }

    /**
     * Whether delete() would go through, asked before the person confirms: null when it would,
     * otherwise what keeps the order (not_cancelled, money, shipment, remittance, returns,
     * promotions, loyalty, reviews or other). The same deletes run and are rolled back.
     */
    public function blocker(Order $order): ?string
    {
        DB::beginTransaction();
        try {
            $locked = $this->lock($order);

            return $this->rules($locked) ?? (function () use ($locked) {
                $this->removeRows($locked);

                return null;
            })();
        } catch (QueryException $e) {
            return $this->reason($e);
        } finally {
            DB::rollBack();
        }
    }

    /** What the order's own columns and rows say, before any delete (cheap; also for allowed_actions). */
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

    private function lock(Order $order): Order
    {
        /** @var Order */
        return Order::query()->whereKey($order->getKey())->lockForUpdate()->firstOrFail();
    }

    private function removeRows(Order $locked): void
    {
        DB::statement("SET LOCAL pos.order_purge = 'on'");
        $lineIds = DB::table('order_lines')->where('order_id', $locked->id)->pluck('id')->all();
        if ($lineIds !== []) {
            DB::table('order_line_stock')->whereIn('order_line_id', $lineIds)->delete();
        }
        DB::table('order_lines')->where('order_id', $locked->id)->delete();
        foreach (['order_addresses', 'order_status_history', 'order_edits', 'order_payment_claims', 'order_notes'] as $table) {
            DB::table($table)->where('order_id', $locked->id)->delete();
        }
        DB::table('orders')->where('id', $locked->id)->delete();
        DB::statement("SET LOCAL pos.order_purge = 'off'");
    }

    private static function refused(Order $order, string $reason): BusinessRuleViolation
    {
        return new BusinessRuleViolation(
            'ORDER_HAS_HISTORY',
            $reason === 'not_cancelled'
                ? "{$order->number} is not cancelled; cancel it first."
                : "{$order->number} has payments, a parcel, a return, points or a coupon behind it, so it cannot be deleted for good.",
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
