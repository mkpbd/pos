<?php

namespace App\Modules\Purchasing\Application\Services;

use App\Modules\Purchasing\Domain\Procurement\ApprovalPolicy;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * SC8 §3: writes supplier price points (in the caller's transaction). A point's unit cost is
 * the net price per stock unit after the line discount, before the bill discount (see the
 * supplier_price_history migration for why). Receipts and quotes keep one point per variant
 * (the partial unique index makes a repeated write a no-op); a quote recorded again replaces
 * its points; the catalog writes only when its unit cost changes.
 */
class SupplierPriceHistory
{
    public const RECEIPT = 'goods_receipt';

    public const QUOTE = 'supplier_quote';

    public const CATALOG = 'catalog';

    /**
     * A posted receipt's accepted lines (quantity-weighted per variant; free lines skipped).
     *
     * @param  list<array<string, mixed>>  $lines  with variant_id, unit_cost, discount_percent and the accepted `quantity`
     */
    public function receipt(string $organizationId, string $supplierId, string $receiptId, string $recordedOn, array $lines): void
    {
        $sums = [];
        foreach ($lines as $line) {
            $quantity = (string) $line['quantity'];
            $net = ApprovalPolicy::netUnitCost((string) $line['unit_cost'], (string) ($line['discount_percent'] ?? '0'));
            if (Decimal::compare($quantity, '0') <= 0 || Decimal::compare($net, '0') <= 0) {
                continue;
            }
            $sum = $sums[$line['variant_id']] ?? ['value' => '0', 'quantity' => '0'];
            $sums[$line['variant_id']] = [
                'value' => Decimal::add($sum['value'], Decimal::mul($net, $quantity, 14), 14),
                'quantity' => Decimal::add($sum['quantity'], $quantity, 3),
            ];
        }

        $this->insert($organizationId, $supplierId, self::RECEIPT, $receiptId, $recordedOn, array_map(
            fn (array $sum) => Decimal::div($sum['value'], $sum['quantity'], 4),
            $sums,
        ));
    }

    /**
     * A recorded quote's prices (replaces the quote's earlier points; a declined quote has none).
     *
     * @param  array<string, string>  $prices  variant id → unit price
     */
    public function quote(string $organizationId, string $supplierId, string $quoteId, string $recordedOn, array $prices): void
    {
        DB::table('supplier_price_history')->where('source_type', self::QUOTE)->where('source_id', $quoteId)->delete();
        $this->insert($organizationId, $supplierId, self::QUOTE, $quoteId, $recordedOn, array_map(fn ($p) => Decimal::round((string) $p, 4), $prices));
    }

    /**
     * A catalog row's unit cost, when it changed (or the row is new).
     */
    public function catalog(string $organizationId, string $supplierId, string $variantId, string $supplierProductId, ?string $before, string $after, string $recordedOn): void
    {
        if ($before !== null && Decimal::compare($before, $after) === 0) {
            return;
        }
        $this->insert($organizationId, $supplierId, self::CATALOG, $supplierProductId, $recordedOn, [$variantId => Decimal::round($after, 4)]);
    }

    /**
     * @param  array<string, string>  $costs  variant id → unit cost
     */
    private function insert(string $organizationId, string $supplierId, string $sourceType, string $sourceId, string $recordedOn, array $costs): void
    {
        if ($costs === []) {
            return;
        }
        $now = now();
        DB::table('supplier_price_history')->insertOrIgnore(array_map(fn (string $variantId, string $cost) => [
            'id' => (string) Str::uuid(),
            'organization_id' => $organizationId,
            'supplier_id' => $supplierId,
            'variant_id' => $variantId,
            'unit_cost' => $cost,
            'source_type' => $sourceType,
            'source_id' => $sourceId,
            'recorded_on' => $recordedOn,
            'created_at' => $now,
        ], array_keys($costs), array_values($costs)));
    }
}
