<?php

namespace App\Modules\Products\Application\Actions;

use App\Modules\Products\Application\Contracts\VariantWebData;
use App\Modules\Products\Application\DTOs\ProductData;
use App\Modules\Products\Infrastructure\Models\Product;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * RP1: creates a product (SaveProduct) and, in the same transaction, the online store's regular
 * price (compare-at price, shown crossed out next to the selling price) of its variants, as the
 * variant grid does for existing products. Prices are written only when `$withWebData` (the user
 * may manage the online catalog); each must be above its row's selling price.
 */
class CreateProduct
{
    public function __construct(
        private readonly SaveProduct $save,
        private readonly VariantWebData $webData,
    ) {}

    /**
     * @param  array<int, array<string, mixed>>  $rows  the request's `variants` rows (option_values, selling_price, compare_at_price?)
     */
    public function __invoke(ProductData $data, array $rows, bool $withWebData): Product
    {
        $prices = [];
        $errors = [];
        foreach ($withWebData ? $rows : [] as $i => $row) {
            $price = $row['compare_at_price'] ?? null;
            if ($price === null || trim((string) $price) === '') {
                continue;
            }
            if (Decimal::compare((string) $price, (string) ($row['selling_price'] ?? '0')) <= 0) {
                $errors["variants.{$i}.compare_at_price"] = ['The regular price must be higher than the selling price.'];

                continue;
            }
            $prices[SaveVariantGrid::combination((array) ($row['option_values'] ?? []))] = Decimal::round((string) $price, 2);
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return DB::transaction(function () use ($data, $prices) {
            $product = ($this->save)(null, $data);
            if ($prices !== []) {
                $byVariant = [];
                foreach ($product->variants()->get(['id', 'option_values']) as $variant) {
                    $key = SaveVariantGrid::combination((array) $variant->option_values);
                    if (isset($prices[$key])) {
                        $byVariant[$variant->id] = $prices[$key];
                    }
                }
                if ($byVariant !== []) {
                    $this->webData->saveCompareAtPrices($byVariant);
                }
            }

            return $product;
        });
    }
}
