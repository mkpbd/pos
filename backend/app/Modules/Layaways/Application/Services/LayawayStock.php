<?php

namespace App\Modules\Layaways\Application\Services;

use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\StockChange;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\Layaways\Infrastructure\Models\Layaway;
use App\Modules\Layaways\Infrastructure\Models\LayawayLine;
use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * LAY1: the goods of a layaway leave the shelf when it is made (`layaway`, first-expiry batches,
 * never below zero) and come back to the batches they left (`layaway_release`, at the cost they
 * left at) when it is cancelled or, at pickup, right before the sale takes them again.
 */
class LayawayStock
{
    public function __construct(private readonly StockLedger $ledger) {}

    /**
     * @param  list<array<string, mixed>>  $lines  the priced lines (`variant_id`, `quantity`, `track_stock`)
     * @return array<int, array{unit_cost: ?string, allocations: ?list<array{batch_id: ?string, quantity: string, unit_cost: string}>}> by line index
     */
    public function setAside(string $storeId, array $lines, StockReference $reference): array
    {
        $changes = [];
        foreach ($lines as $i => $line) {
            if ($line['track_stock']) {
                $changes[$i] = new StockChange($storeId, $line['variant_id'], null, MovementType::Layaway, $line['quantity'], allocateBatches: true);
            }
        }
        $posted = $changes === [] ? [] : array_combine(array_keys($changes), $this->ledger->post(array_values($changes), $reference));

        $result = [];
        foreach (array_keys($lines) as $i) {
            $result[$i] = isset($posted[$i]) ? [
                'unit_cost' => $posted[$i]['unit_cost'],
                'allocations' => array_map(fn (array $a) => ['batch_id' => $a['batch_id'], 'quantity' => $a['quantity'], 'unit_cost' => $a['unit_cost']], $posted[$i]['allocations']),
            ] : ['unit_cost' => null, 'allocations' => null];
        }

        return $result;
    }

    /** Puts every set-aside quantity back (inside the caller's transaction, the layaway locked). */
    public function release(Layaway $layaway, string $referenceType): void
    {
        $changes = [];
        foreach ($layaway->lines as $line) {
            /** @var LayawayLine $line */
            if (! $line->track_stock || $line->unit_cost === null) {
                continue;
            }
            $allocations = $line->stock_allocations ?: [['batch_id' => null, 'quantity' => $line->quantity, 'unit_cost' => $line->unit_cost]];
            foreach ($allocations as $allocation) {
                if (Decimal::compare((string) $allocation['quantity'], '0') <= 0) {
                    continue;
                }
                $changes[] = new StockChange($layaway->store_id, $line->variant_id, $allocation['batch_id'], MovementType::LayawayRelease, (string) $allocation['quantity'], (string) $allocation['unit_cost']);
            }
        }
        if ($changes !== []) {
            $this->ledger->post($changes, new StockReference($referenceType, $layaway->id, $layaway->number));
        }
    }
}
