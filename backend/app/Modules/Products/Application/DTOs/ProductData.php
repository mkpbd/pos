<?php

namespace App\Modules\Products\Application\DTOs;

use App\Modules\Products\Domain\ProductType;

final readonly class ProductData
{
    /**
     * @param  list<array{name: string, values: list<string>}>|null  $options
     * @param  list<VariantData>|null  $variants  PC-01: null (update only) keeps the stored variants and options
     * @param  list<string>|null  $extraCategoryIds
     */
    public function __construct(
        public string $name,
        public ?string $description,
        public ProductType $type,
        public ?string $categoryId,
        public ?string $brandId,
        public string $unitId,
        public ?string $taxRateId,
        public bool $trackStock,
        public bool $trackBatches,
        public bool $trackSerials,
        public ?string $maxDiscountPercent,
        public ?array $options,
        public bool $isActive,
        public ?array $variants,
        // POS1a: sold at a price typed at the till; null keeps the stored value (false when new).
        public ?bool $openPrice = null,
        // MC1: categories besides the main one; null keeps the stored ones.
        public ?array $extraCategoryIds = null,
    ) {}

    /**
     * @param  array<string, mixed>  $data  validated request data
     */
    public static function fromArray(array $data): self
    {
        $type = ProductType::from($data['type'] ?? ProductType::Standard->value);
        $isService = $type === ProductType::Service;
        $keepsVariants = ! array_key_exists('variants', $data);

        return new self(
            name: trim($data['name']),
            description: $data['description'] ?? null,
            type: $type,
            categoryId: $data['category_id'] ?? null,
            brandId: $data['brand_id'] ?? null,
            unitId: $data['unit_id'],
            taxRateId: $data['tax_rate_id'] ?? null,
            // Services are never stocked, whatever the client sends.
            trackStock: ! $isService && (bool) ($data['track_stock'] ?? true),
            trackBatches: ! $isService && (bool) ($data['track_batches'] ?? false),
            trackSerials: ! $isService && (bool) ($data['track_serials'] ?? false),
            maxDiscountPercent: isset($data['max_discount_percent']) ? (string) $data['max_discount_percent'] : null,
            options: $keepsVariants || empty($data['options']) ? null : array_map(
                fn (array $o) => ['name' => trim($o['name']), 'values' => array_values(array_map(fn ($v) => trim((string) $v), $o['values']))],
                $data['options'],
            ),
            isActive: (bool) ($data['is_active'] ?? true),
            variants: $keepsVariants ? null : array_map(VariantData::fromArray(...), $data['variants']),
            openPrice: array_key_exists('open_price', $data) && $data['open_price'] !== null ? (bool) $data['open_price'] : null,
            extraCategoryIds: isset($data['extra_category_ids'])
                ? array_values(array_diff(array_unique(array_map(strtolower(...), $data['extra_category_ids'])), [strtolower((string) ($data['category_id'] ?? ''))]))
                : null,
        );
    }

    /**
     * The same details with the given options and variants (PC-01: the stored ones, read under lock).
     *
     * @param  list<array{name: string, values: list<string>}>|null  $options
     * @param  list<VariantData>  $variants
     */
    public function withVariants(?array $options, array $variants): self
    {
        return new self(
            name: $this->name,
            description: $this->description,
            type: $this->type,
            categoryId: $this->categoryId,
            brandId: $this->brandId,
            unitId: $this->unitId,
            taxRateId: $this->taxRateId,
            trackStock: $this->trackStock,
            trackBatches: $this->trackBatches,
            trackSerials: $this->trackSerials,
            maxDiscountPercent: $this->maxDiscountPercent,
            options: $options,
            isActive: $this->isActive,
            variants: $variants,
            openPrice: $this->openPrice,
            extraCategoryIds: $this->extraCategoryIds,
        );
    }
}
