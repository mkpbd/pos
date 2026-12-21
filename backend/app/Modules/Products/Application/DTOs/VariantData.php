<?php

namespace App\Modules\Products\Application\DTOs;

use App\Modules\Shared\Domain\ValueObjects\Decimal;

final readonly class VariantData
{
    /**
     * @param  array<string, string>  $optionValues  option name => value, e.g. ["Size" => "L"]
     * @param  list<string>  $barcodes  every code of the variant (unit and pack barcodes)
     * @param  array<string, array{units: string, pack_name: ?string, price?: ?string}>  $packs  ST2c: barcodes sent as objects, by code (SC10: `price` per pack when the key was sent)
     * @param  list<array{min_quantity: string, price: string}>|null  $priceTiers  ST2c: null keeps the stored list
     * @param  list<array{branch_id: string, price: string}>|null  $branchPrices  ST2c: null keeps the stored list
     * @param  bool  $setsWeight  BD2a: false (weight_grams left out) keeps the stored weight
     */
    public function __construct(
        public ?string $id,
        public ?string $sku,
        public ?string $name,
        public array $optionValues,
        // PC-02: null (cost not sent: no products.view_cost) keeps the stored cost, 0.00 when new.
        public ?string $purchasePrice,
        public string $sellingPrice,
        public ?string $wholesalePrice,
        public string $reorderLevel,
        public array $barcodes,
        public bool $isActive,
        public array $packs = [],
        public ?array $priceTiers = null,
        public ?array $branchPrices = null,
        public ?int $weightGrams = null,
        public bool $setsWeight = false,
    ) {}

    /**
     * @param  array<string, mixed>  $data  validated request data
     */
    public static function fromArray(array $data): self
    {
        $sku = isset($data['sku']) ? trim((string) $data['sku']) : '';

        // ST2c: a barcode is a code, or {barcode, units, pack_name} for a pack (carton, box).
        $barcodes = [];
        $packs = [];
        foreach ($data['barcodes'] ?? [] as $entry) {
            if (! is_array($entry)) {
                $barcodes[] = trim((string) $entry);

                continue;
            }
            $code = trim((string) ($entry['barcode'] ?? ''));
            $units = isset($entry['units']) ? Decimal::round((string) $entry['units'], 3) : '1.000';
            $name = isset($entry['pack_name']) ? trim((string) $entry['pack_name']) : '';
            $barcodes[] = $code;
            $packs[$code] = ['units' => $units, 'pack_name' => Decimal::compare($units, '1') > 0 && $name !== '' ? $name : null];
            // SC10: the pack price, when sent ('' / null clears it; packs of one unit have none).
            if (array_key_exists('price', $entry)) {
                $price = $entry['price'] === null || trim((string) $entry['price']) === '' ? null : Decimal::round((string) $entry['price'], 2);
                $packs[$code]['price'] = Decimal::compare($units, '1') > 0 ? $price : null;
            }
        }

        return new self(
            id: $data['id'] ?? null,
            sku: $sku === '' ? null : $sku,
            name: isset($data['name']) && trim($data['name']) !== '' ? trim($data['name']) : null,
            optionValues: array_map('strval', $data['option_values'] ?? []),
            purchasePrice: isset($data['purchase_price']) ? (string) $data['purchase_price'] : null,
            sellingPrice: (string) $data['selling_price'],
            wholesalePrice: isset($data['wholesale_price']) ? (string) $data['wholesale_price'] : null,
            reorderLevel: isset($data['reorder_level']) ? (string) $data['reorder_level'] : '0',
            barcodes: $barcodes,
            isActive: (bool) ($data['is_active'] ?? true),
            packs: $packs,
            priceTiers: isset($data['price_tiers']) ? array_values(array_map(fn (array $t) => [
                'min_quantity' => Decimal::round((string) $t['min_quantity'], 3),
                'price' => Decimal::round((string) $t['price'], 2),
            ], $data['price_tiers'])) : null,
            branchPrices: isset($data['branch_prices']) ? array_values(array_map(fn (array $b) => [
                'branch_id' => strtolower((string) $b['branch_id']),
                'price' => Decimal::round((string) $b['price'], 2),
            ], $data['branch_prices'])) : null,
            weightGrams: isset($data['weight_grams']) ? (int) $data['weight_grams'] : null,
            setsWeight: array_key_exists('weight_grams', $data),
        );
    }
}
