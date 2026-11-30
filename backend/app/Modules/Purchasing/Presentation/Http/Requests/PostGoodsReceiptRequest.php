<?php

namespace App\Modules\Purchasing\Presentation\Http\Requests;

use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Purchasing\Domain\LandedCost\AllocationBasis;
use App\Modules\Purchasing\Domain\LandedCost\ChargeType;
use App\Modules\Purchasing\Domain\RejectionReason;
use App\Modules\Shared\Infrastructure\Validation\TenantUnique;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class PostGoodsReceiptRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'supplier_id' => ['required', 'uuid'],
            'store_id' => ['required', 'uuid'],
            'purchase_order_id' => ['nullable', 'uuid'],
            'supplier_invoice_number' => [
                'nullable', 'string', 'max:64',
                (new TenantUnique('goods_receipts', 'supplier_invoice_number'))
                    ->where('supplier_id', (string) $this->input('supplier_id'))
                    ->withMessage('This supplier invoice has already been recorded.'),
            ],
            'invoice_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:'.app(OrganizationDate::class)->today()],
            'due_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:invoice_date'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.variant_id' => ['required', 'uuid'],
            'lines.*.purchase_order_line_id' => [Rule::prohibitedIf(! $this->filled('purchase_order_id')), 'nullable', 'uuid'],
            // SC8: or in packs — `pack_quantity` (delivered packs; optionally `pack_unit_cost`, the price per pack) of
            // `pack_barcode_id`. Left out on a line received against an order line ordered in a pack, that pack applies.
            'lines.*.quantity' => ['required_without:lines.*.pack_quantity', 'regex:/^\d{1,15}(\.\d{1,3})?$/', 'not_regex:/^0+(\.0+)?$/'],
            'lines.*.unit_cost' => ['required_without:lines.*.pack_unit_cost', 'decimal:0,4', 'min:0', 'max:99999999999999'],
            'lines.*.tax_rate' => ['nullable', 'decimal:0,4', 'min:0', 'max:100'],
            // ST2a: line discount % (below 100) and free units on top of the quantity. Left out on a
            // line received against a purchase order, the order line's values apply.
            'lines.*.discount_percent' => ['nullable', 'decimal:0,4', 'min:0', 'max:99.9999'],
            'lines.*.bonus_quantity' => ['nullable', 'regex:/^\d{1,15}(\.\d{1,3})?$/'],
            'lines.*.pack_barcode_id' => ['nullable', 'uuid'],
            'lines.*.pack_quantity' => ['nullable', 'regex:/^\d{1,15}(\.\d{1,3})?$/', 'not_regex:/^0+(\.0+)?$/'],
            'lines.*.pack_unit_cost' => ['nullable', 'decimal:0,4', 'min:0', 'max:99999999999999'],
            'lines.*.batch_number' => ['nullable', 'string', 'max:64'],
            'lines.*.expires_on' => ['nullable', 'date_format:Y-m-d'],
            'lines.*.manufactured_on' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:'.app(OrganizationDate::class)->today()],
            // ST2d: one serial number per unit (quantity + bonus) of a serial-tracked variant.
            'lines.*.serials' => ['sometimes', 'nullable', 'array', 'max:10000'],
            'lines.*.serials.*' => ['string', 'max:100'],
            // SC5: the quality check — the part of `quantity` (delivered) refused, why, and a note. Only
            // the accepted quantity is stocked and billed. Ignored when receipts await inspection.
            ...self::rejectionRules('lines.*'),
            // SC3: landed cost charges, allocated over the lines.
            ...self::chargeRules('charges'),
            // Who bills the charge; empty = included in the main supplier's invoice.
            'charges.*.charge_supplier_id' => ['nullable', 'uuid'],
            // SC4b: a whole-bill discount spread over the lines; and the approval of prices above the order tolerance.
            'bill_discount' => ['nullable', 'array'],
            'bill_discount.type' => ['required_with:bill_discount', Rule::in(['amount', 'percent'])],
            'bill_discount.value' => ['required_with:bill_discount', 'regex:/^\d{1,15}(\.\d{1,4})?$/',
                ...($this->input('bill_discount.type') === 'percent' ? ['decimal:0,4', 'max:100'] : ['decimal:0,2'])],
            'approve_variance' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * SC5: shared with the inspection of a receipt.
     *
     * @return array<string, mixed>
     */
    public static function rejectionRules(string $line): array
    {
        return [
            "{$line}.rejected_quantity" => ['nullable', 'regex:/^\d{1,15}(\.\d{1,3})?$/'],
            "{$line}.rejection_reason" => ['nullable', Rule::enum(RejectionReason::class)],
            "{$line}.rejection_note" => ['nullable', 'string', 'max:500'],
        ];
    }

    /**
     * Shared with landed cost vouchers.
     *
     * @return array<string, mixed>
     */
    public static function chargeRules(string $key, bool $required = false): array
    {
        return [
            $key => [$required ? 'required' : 'sometimes', 'array', ...($required ? ['min:1'] : []), 'max:20'],
            "{$key}.*.type" => ['required', Rule::enum(ChargeType::class)],
            "{$key}.*.description" => ['nullable', 'string', 'max:120'],
            "{$key}.*.amount" => ['required', 'regex:/^\d{1,15}(\.\d{1,2})?$/', 'not_regex:/^0+(\.0+)?$/'],
            "{$key}.*.tax_amount" => ['nullable', 'regex:/^\d{1,15}(\.\d{1,2})?$/'],
            "{$key}.*.allocation" => ['required', Rule::enum(AllocationBasis::class)],
        ];
    }

    public function messages(): array
    {
        return [
            'lines.*.quantity.regex' => 'Enter a positive quantity with up to 3 decimals.',
            'lines.*.quantity.not_regex' => 'Enter a quantity greater than zero.',
            'lines.*.discount_percent.max' => 'The discount must be below 100 %.',
            'lines.*.bonus_quantity.regex' => 'Enter a free quantity of zero or more with up to 3 decimals.',
            'lines.*.rejected_quantity.regex' => 'Enter a rejected quantity of zero or more with up to 3 decimals.',
            'lines.*.purchase_order_line_id.prohibited' => 'Order lines can only be referenced when receiving against a purchase order.',
            'charges.*.amount.regex' => 'Enter an amount with up to 2 decimals.',
            'charges.*.amount.not_regex' => 'Enter an amount greater than zero.',
            'charges.*.tax_amount.regex' => 'Enter a tax amount of zero or more with up to 2 decimals.',
            'bill_discount.value.regex' => 'Enter a discount of zero or more.',
            'bill_discount.value.decimal' => 'Enter an amount with up to 2 decimals (a percent with up to 4).',
        ];
    }
}
