<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Orders\Domain\ShipmentStatus;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shipping\Application\Contracts\CourierGateway;
use App\Modules\Shipping\Domain\CourierParcelStatus;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Log;

/**
 * SHIP1: courier statuses of parcels booked through a courier's API, from its webhook or
 * from the scheduled check (`orders:courier-sync`) — in the current organization.
 *
 * A status the shipment already has changes nothing (webhooks may come twice). Otherwise it
 * is kept on the shipment (`courier_status`) and, when it means something for the store
 * (CourierParcelStatus::outcome), recorded as a shipment event by the system (no staff
 * member) through OrderWorkflow::shipmentEvent — `delivered` delivers the order, `returned`
 * lets staff cancel and restock it. An update the order can no longer take (e.g. staff
 * delivered it by hand already) is kept as the courier status only.
 */
class SyncCourierShipments
{
    /** Parcels are checked at most once per this many minutes by the schedule. */
    public const INTERVAL_MINUTES = 55;

    /** Parcels shipped longer ago than this are left to staff. */
    public const MAX_AGE_DAYS = 45;

    public function __construct(
        private readonly OrderWorkflow $workflow,
        private readonly CourierGateway $gateway,
    ) {}

    /**
     * @return bool whether the shipment changed
     */
    public function apply(Shipment $shipment, CourierParcelStatus $status): bool
    {
        $now = CarbonImmutable::now();
        if ($shipment->courier_status === $status->raw) {
            $shipment->update(['courier_synced_at' => $now]);

            return false;
        }

        $target = match ($status->outcome) {
            CourierParcelStatus::DELIVERED => ShipmentStatus::Delivered,
            CourierParcelStatus::RETURNED => ShipmentStatus::Returned,
            CourierParcelStatus::IN_TRANSIT => ShipmentStatus::InTransit,
            default => null,
        };
        if ($target !== null && ! $shipment->status->isFinal()) {
            /** @var Order $order */
            $order = Order::query()->findOrFail($shipment->order_id);
            try {
                $this->workflow->shipmentEvent($order, $target, mb_substr("{$shipment->courier_name}: {$status->label}", 0, 200), null, null);
            } catch (BusinessRuleViolation $e) {
                Log::info('Courier status not applied to the order', ['order' => $order->number, 'courier_status' => $status->raw, 'reason' => $e->errorCode]);
            }
        }
        Shipment::query()->whereKey($shipment->id)->update(['courier_status' => $status->raw, 'courier_synced_at' => $now, 'updated_at' => $now]);

        return true;
    }

    /**
     * Asks the courier now (the order page's *Check status* and the schedule).
     *
     * @throws BusinessRuleViolation COURIER_NOT_CONNECTED, COURIER_API_ERROR, SHIPMENT_NOT_BOOKED
     */
    public function refresh(Shipment $shipment): bool
    {
        if ($shipment->consignment_id === null || $shipment->courier_id === null) {
            throw new BusinessRuleViolation('SHIPMENT_NOT_BOOKED', 'This parcel was not booked through a courier API.');
        }

        return $this->apply($shipment, $this->gateway->status($shipment->courier_id, $shipment->consignment_id));
    }

    /**
     * The schedule's run for the current organization: open booked parcels not read for an
     * hour, oldest check first. Errors are logged and skipped.
     *
     * @return array{checked: int, changed: int, failed: int}
     */
    public function due(int $limit = 200): array
    {
        $shipments = Shipment::query()
            ->whereNotNull('consignment_id')
            ->whereNotNull('courier_id')
            ->whereIn('status', [ShipmentStatus::HandedOver->value, ShipmentStatus::InTransit->value])
            ->where('shipped_at', '>=', now()->subDays(self::MAX_AGE_DAYS))
            ->where(fn ($q) => $q->whereNull('courier_synced_at')->orWhere('courier_synced_at', '<=', now()->subMinutes(self::INTERVAL_MINUTES)))
            ->orderByRaw('courier_synced_at NULLS FIRST')
            ->limit($limit)
            ->get();

        $counts = ['checked' => 0, 'changed' => 0, 'failed' => 0];
        foreach ($shipments as $shipment) {
            try {
                $counts['changed'] += $this->refresh($shipment) ? 1 : 0;
                $counts['checked']++;
            } catch (BusinessRuleViolation $e) {
                $counts['failed']++;
                Log::warning('Courier status check failed', ['shipment' => $shipment->id, 'reason' => $e->errorCode, 'message' => $e->getMessage()]);
                // Not again before the next interval.
                Shipment::query()->whereKey($shipment->id)->update(['courier_synced_at' => now()]);
            }
        }

        return $counts;
    }
}
