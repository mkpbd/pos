<?php

namespace App\Modules\Products\Presentation\Http\Requests;

use App\Modules\Products\Domain\Barcode;
use App\Modules\Products\Domain\ProductDefinitionRules;
use App\Modules\Products\Domain\ProductType;
use Closure;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * Shape of a full product definition (create and replace). Cross-field rules
 * (options vs. variants, SKU/barcode uniqueness) live in the domain/action.
 * Audit PC-01: on update `variants` (and with them `options`) may be left out; the stored
 * variants are then kept as they are, so saving the details never resends stale prices.
 * Audit PC-02: without `products.view_cost` a cost price may not be sent (kept / 0.00 when new).
 */
class SaveProductRequest extends FormRequest
{
    public function rules(): array
    {
        $money = ['required', 'decimal:0,2', 'min:0', 'max:9999999999999999'];
        $creating = $this->isMethod('POST');

        return [
            'name' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:5000'],
            'type' => ['required', Rule::enum(ProductType::class)],
            'category_id' => ['nullable', 'uuid'],
            // MC1: categories besides the main one; left out = kept, [] = none.
            'extra_category_ids' => ['sometimes', 'nullable', 'array', 'max:20'],
            'extra_category_ids.*' => ['uuid', 'distinct'],
            'brand_id' => ['nullable', 'uuid'],
            'unit_id' => ['required', 'uuid'],
            'tax_rate_id' => ['nullable', 'uuid'],
            'track_stock' => ['boolean'],
            'track_batches' => ['boolean'],
            'track_serials' => ['boolean'],
            'max_discount_percent' => ['nullable', 'decimal:0,2', 'min:0', 'max:100'],
            // POS1a: the price is typed at the till.
            'open_price' => ['sometimes', 'boolean'],
            'is_active' => ['boolean'],

            'options' => ['nullable', 'array', 'max:3'],
            'options.*.name' => ['required', 'string', 'max:50'],
            'options.*.values' => ['required', 'array', 'min:1', 'max:50'],
            'options.*.values.*' => ['required', 'string', 'max:50'],

            'variants' => [$creating ? 'required' : 'sometimes', 'array', 'min:1', 'max:'.ProductDefinitionRules::MAX_VARIANTS],
            'variants.*.id' => ['nullable', 'uuid'],
            'variants.*.sku' => ['nullable', 'string', 'max:64', 'regex:/^[A-Za-z0-9\-_.\/]+$/'],
            'variants.*.name' => ['nullable', 'string', 'max:255'],
            'variants.*.option_values' => ['array'],
            'variants.*.option_values.*' => ['string', 'max:50'],
            'variants.*.purchase_price' => self::costRule($this, $money),
            'variants.*.selling_price' => $money,
            'variants.*.wholesale_price' => ['nullable', 'decimal:0,2', 'min:0', 'max:9999999999999999'],
            'variants.*.reorder_level' => ['nullable', 'decimal:0,3', 'min:0', 'max:999999999999999'],
            'variants.*.is_active' => ['boolean'],
            // RP1: the online store's regular price (compare-at), new products only; saved for users who manage the online catalog.
            'variants.*.compare_at_price' => ['sometimes', 'nullable', 'regex:/^\d{1,16}(\.\d{1,2})?$/'],
            // BD2a: delivery weight in grams (null = not set); left out = kept.
            'variants.*.weight_grams' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:1000000'],
            ...self::packAndPriceRules(),
        ];
    }

    public function messages(): array
    {
        return ['variants.*.purchase_price.prohibited' => self::COST_REFUSED];
    }

    public function after(): array
    {
        return [function (Validator $validator) {
            // Options describe the variants: they are replaced together or kept together.
            if (! $this->isMethod('POST') && ! $this->has('variants') && $this->has('options')) {
                $validator->errors()->add('options', 'Send the variants together with the options.');
            }
        }];
    }

    public const COST_REFUSED = 'You may not change cost prices.';

    /**
     * PC-02: users who cannot see cost prices may not set them either (the variant grid and bulk
     * edit share this rule).
     *
     * @param  list<string>  $money
     * @return list<string>
     */
    public static function costRule(FormRequest $request, array $money): array
    {
        return $request->user()?->can('products.view_cost') ? $money : ['prohibited'];
    }

    /**
     * Barcodes (ST2c: a code, or `{barcode, units, pack_name}` for a pack), quantity breaks and
     * branch prices of each variant — shared with the variant grid. Lists left out are kept.
     *
     * @return array<string, mixed>
     */
    public static function packAndPriceRules(): array
    {
        $money = ['required', 'decimal:0,2', 'min:0', 'max:9999999999999999'];

        return [
            'variants.*.barcodes' => ['array', 'max:10'],
            'variants.*.barcodes.*' => [function (string $attribute, mixed $value, Closure $fail) {
                $code = is_array($value) ? ($value['barcode'] ?? null) : $value;
                if (! is_string($code) || $code === '' || mb_strlen($code) > Barcode::MAX_LENGTH) {
                    $fail('Enter a barcode of at most '.Barcode::MAX_LENGTH.' characters.');
                }
            }],
            'variants.*.barcodes.*.units' => ['sometimes', 'decimal:0,3', 'min:1', 'max:999999'],
            'variants.*.barcodes.*.pack_name' => ['sometimes', 'nullable', 'string', 'max:40'],
            // SC10: selling price of the whole pack.
            'variants.*.barcodes.*.price' => ['sometimes', 'nullable', 'decimal:0,2', 'min:0.01', 'max:9999999999999999'],
            'variants.*.price_tiers' => ['sometimes', 'nullable', 'array', 'max:20'],
            'variants.*.price_tiers.*.min_quantity' => ['required', 'decimal:0,3', 'gt:1', 'max:999999999999999'],
            'variants.*.price_tiers.*.price' => $money,
            'variants.*.branch_prices' => ['sometimes', 'nullable', 'array', 'max:200'],
            'variants.*.branch_prices.*.branch_id' => ['required', 'uuid'],
            'variants.*.branch_prices.*.price' => $money,
        ];
    }
}
