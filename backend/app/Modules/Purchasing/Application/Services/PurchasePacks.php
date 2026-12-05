<?php

namespace App\Modules\Purchasing\Application\Services;

use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrderLine;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Validation\ValidationException;

/**
 * SC8 §4: ordering in cartons. A purchase order or receipt line may be entered in one of the
 * variant's packs (a product_barcodes row with units > 1): `pack_barcode_id`, `pack_quantity`
 * and optionally `pack_unit_cost` (the price per pack). The line still stores and prices stock
 * units: quantity = pack_quantity × units_per_pack (3 dp) and unit_cost = pack_unit_cost ÷
 * units_per_pack (4 dp). A `quantity` / `unit_cost` sent beside them must agree (else 422).
 * Bonus and rejected quantities stay in stock units.
 *
 * A receipt line received against an order line that was ordered in a pack uses that pack
 * unless the line names a pack itself (`pack_barcode_id`, null = pieces); when a line with a
 * pack only gives `quantity`, the pack count is derived when it is exact at 3 dp (120 of a
 * carton of 24 = 5 cartons). Otherwise a defaulted line falls back to pieces (25 of a carton
 * of 24) and a line naming its pack gets a 422 on `pack_quantity`.
 */
class PurchasePacks
{
    public function __construct(private readonly ProductDirectory $products) {}

    /**
     * Per line, `quantity` and `unit_cost` in stock units and `pack` (the columns to store:
     * pack_barcode_id, pack_quantity, units_per_pack, pack_name, pack_unit_cost; all null in pieces).
     *
     * @param  list<array<string, mixed>>  $lines
     * @param  array<int, array{pack_barcode_id: string, unit_cost: string, pack_unit_cost: ?string}>  $defaults  by line index (receipt from an order)
     * @return list<array<string, mixed>>
     *
     * @throws ValidationException
     */
    public function apply(string $organizationId, array $lines, array $defaults = []): array
    {
        $pieces = ['pack_barcode_id' => null, 'pack_quantity' => null, 'units_per_pack' => null, 'pack_name' => null, 'pack_unit_cost' => null];
        $packIds = [];
        foreach ($lines as $i => $line) {
            $packIds[$i] = array_key_exists('pack_barcode_id', $line) ? $line['pack_barcode_id'] : ($defaults[$i]['pack_barcode_id'] ?? null);
        }
        $wanted = array_values(array_unique(array_map(fn (array $l) => (string) $l['variant_id'], array_filter($lines, fn (array $l, int $i) => filled($packIds[$i]), ARRAY_FILTER_USE_BOTH))));
        $variants = $wanted === [] ? [] : $this->products->variants($organizationId, $wanted);

        $errors = [];
        foreach ($lines as $i => $line) {
            $key = "lines.{$i}";
            $lines[$i]['pack'] = $pieces;
            if (! filled($packIds[$i])) {
                if (filled($line['pack_quantity'] ?? null) || filled($line['pack_unit_cost'] ?? null)) {
                    $errors["{$key}.pack_barcode_id"] = ['Choose the pack the quantity or price is in.'];
                }

                continue;
            }
            $explicit = array_key_exists('pack_barcode_id', $line);
            $pack = collect($variants[$line['variant_id']]['packs'] ?? [])->firstWhere('id', $packIds[$i]);
            if ($pack === null || Decimal::compare($pack['units'], '1') <= 0) {
                $errors["{$key}.pack_barcode_id"] = ['This pack does not belong to the product.'];

                continue;
            }
            $units = Decimal::round($pack['units'], 3);

            $quantity = filled($line['quantity'] ?? null) ? Decimal::round((string) $line['quantity'], 3) : null;
            if (filled($line['pack_quantity'] ?? null)) {
                $packQuantity = Decimal::round((string) $line['pack_quantity'], 3);
                $derived = Decimal::mul($packQuantity, $units, 3);
                if ($quantity !== null && Decimal::compare($quantity, $derived) !== 0) {
                    $errors["{$key}.quantity"] = [__('The quantity must be :derived (:pack_quantity × :units), or leave it out.', ['derived' => $derived, 'pack_quantity' => $packQuantity, 'units' => $units])];

                    continue;
                }
            } elseif ($quantity !== null && Decimal::compare(Decimal::mul($packQuantity = Decimal::div($quantity, $units, 3), $units, 3), $quantity) === 0) {
                $derived = $quantity;
            } elseif ($explicit) {
                $errors["{$key}.pack_quantity"] = ['Enter the number of packs.'];

                continue;
            } else {
                // The order's pack does not fit this delivery (e.g. 25 of a carton of 24): pieces.
                continue;
            }
            if (Decimal::compare($derived, '0') <= 0) {
                $errors["{$key}.pack_quantity"] = ['Enter a number of packs greater than zero.'];

                continue;
            }

            $unitCost = filled($line['unit_cost'] ?? null) ? Decimal::round((string) $line['unit_cost'], 4) : null;
            $packUnitCost = filled($line['pack_unit_cost'] ?? null) ? Decimal::round((string) $line['pack_unit_cost'], 4) : null;
            if ($packUnitCost !== null) {
                $perUnit = Decimal::div($packUnitCost, $units, 4);
                if ($unitCost !== null && Decimal::compare($unitCost, $perUnit) !== 0) {
                    $errors["{$key}.unit_cost"] = [__('The unit cost must be :per_unit (:pack_unit_cost ÷ :units), or leave it out.', ['per_unit' => $perUnit, 'pack_unit_cost' => $packUnitCost, 'units' => $units])];

                    continue;
                }
                $unitCost = $perUnit;
            } elseif (! $explicit && $unitCost !== null && ($defaults[$i]['pack_unit_cost'] ?? null) !== null
                && Decimal::compare($unitCost, $defaults[$i]['unit_cost']) === 0) {
                // Received at the ordered price: the order's price per pack still applies.
                $packUnitCost = Decimal::round($defaults[$i]['pack_unit_cost'], 4);
            }

            $lines[$i]['quantity'] = $derived;
            $lines[$i]['unit_cost'] = $unitCost;
            $lines[$i]['pack'] = [
                'pack_barcode_id' => $pack['id'],
                'pack_quantity' => $packQuantity,
                'units_per_pack' => $units,
                'pack_name' => $pack['pack_name'],
                'pack_unit_cost' => $packUnitCost,
            ];
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $lines;
    }

    /**
     * The pack of each order line a receipt line is received against (lines of orders ordered
     * in a pack only), by receipt line index (unlocked read: order lines are fixed once placed).
     *
     * @param  list<array<string, mixed>>  $lines
     * @return array<int, array{pack_barcode_id: string, unit_cost: string, pack_unit_cost: ?string}>
     */
    public function orderDefaults(?string $orderId, array $lines): array
    {
        $ids = array_values(array_filter(array_map(fn (array $l) => $l['purchase_order_line_id'] ?? null, $lines), fn ($id) => is_string($id) && $id !== ''));
        if (! filled($orderId) || $ids === []) {
            return [];
        }
        $orderLines = PurchaseOrderLine::query()->where('purchase_order_id', $orderId)->whereKey($ids)->whereNotNull('pack_barcode_id')
            ->get(['id', 'variant_id', 'unit_cost', 'pack_barcode_id', 'pack_unit_cost'])->keyBy('id');

        $defaults = [];
        foreach ($lines as $i => $line) {
            $orderLine = $orderLines[$line['purchase_order_line_id'] ?? ''] ?? null;
            if ($orderLine !== null && $orderLine->variant_id === ($line['variant_id'] ?? null)) {
                $defaults[$i] = ['pack_barcode_id' => $orderLine->pack_barcode_id, 'unit_cost' => $orderLine->unit_cost, 'pack_unit_cost' => $orderLine->pack_unit_cost];
            }
        }

        return $defaults;
    }
}
