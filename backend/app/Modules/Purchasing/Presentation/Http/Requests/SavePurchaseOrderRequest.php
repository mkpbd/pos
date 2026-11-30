<?php

namespace App\Modules\Purchasing\Presentation\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class SavePurchaseOrderRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'supplier_id' => ['required', 'uuid'],
            'store_id' => ['required', 'uuid'],
            'order_date' => ['required', 'date_format:Y-m-d'],
            'expected_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:order_date'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.variant_id' => ['required', 'uuid', 'distinct'],
            // SC8: or in packs — `pack_quantity` (and optionally `pack_unit_cost`, the price per pack) of `pack_barcode_id`.
            'lines.*.quantity' => ['required_without:lines.*.pack_quantity', 'regex:/^\d{1,15}(\.\d{1,3})?$/', 'not_regex:/^0+(\.0+)?$/'],
            'lines.*.unit_cost' => ['required_without:lines.*.pack_unit_cost', 'decimal:0,4', 'min:0', 'max:99999999999999'],
            'lines.*.tax_rate' => ['nullable', 'decimal:0,4', 'min:0', 'max:100'],
            // ST2a: line discount % (below 100) and free units on top of the quantity.
            'lines.*.discount_percent' => ['nullable', 'decimal:0,4', 'min:0', 'max:99.9999'],
            'lines.*.bonus_quantity' => ['nullable', 'regex:/^\d{1,15}(\.\d{1,3})?$/'],
            'lines.*.pack_barcode_id' => ['nullable', 'uuid'],
            'lines.*.pack_quantity' => ['nullable', 'regex:/^\d{1,15}(\.\d{1,3})?$/', 'not_regex:/^0+(\.0+)?$/'],
            'lines.*.pack_unit_cost' => ['nullable', 'decimal:0,4', 'min:0', 'max:99999999999999'],
        ];
    }

    public function messages(): array
    {
        return [
            'lines.*.variant_id.distinct' => 'Each product may appear only once.',
            'lines.*.quantity.regex' => 'Enter a positive quantity with up to 3 decimals.',
            'lines.*.quantity.not_regex' => 'Enter a quantity greater than zero.',
            'lines.*.discount_percent.max' => 'The discount must be below 100 %.',
            'lines.*.bonus_quantity.regex' => 'Enter a free quantity of zero or more with up to 3 decimals.',
            'lines.*.pack_quantity.regex' => 'Enter a positive number of packs with up to 3 decimals.',
            'lines.*.pack_quantity.not_regex' => 'Enter a number of packs greater than zero.',
        ];
    }
}
