<?php

namespace App\Modules\Products\Presentation\Http\Requests;

use App\Modules\Products\Application\Actions\BulkUpdateProducts;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * SC10: one change applied to many products. `changes` names only what changes; a key left out
 * is untouched, `null` clears a reference (category, brand, tax rate, max discount).
 */
class BulkUpdateProductsRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'product_ids' => ['required', 'array', 'min:1', 'max:'.BulkUpdateProducts::MAX_PRODUCTS],
            'product_ids.*' => ['uuid', 'distinct'],
            'changes' => ['required', 'array:category_id,add_category_ids,brand_id,tax_rate_id,is_active,max_discount_percent,reorder_level,price'],
            'changes.category_id' => ['sometimes', 'nullable', 'uuid'],
            // MC2: shown in these categories too; the ones a product has stay.
            'changes.add_category_ids' => ['sometimes', 'array', 'min:1', 'max:'.BulkUpdateProducts::MAX_EXTRA_CATEGORIES],
            'changes.add_category_ids.*' => ['uuid', 'distinct'],
            'changes.brand_id' => ['sometimes', 'nullable', 'uuid'],
            'changes.tax_rate_id' => ['sometimes', 'nullable', 'uuid'],
            'changes.is_active' => ['sometimes', 'boolean'],
            'changes.max_discount_percent' => ['sometimes', 'nullable', 'decimal:0,2', 'min:0', 'max:100'],
            'changes.reorder_level' => ['sometimes', 'decimal:0,3', 'min:0', 'max:999999999999999'],
            // A price change on every variant: set a value, or move by a percentage / an amount, then round.
            'changes.price' => ['sometimes', 'array:field,mode,value,round'],
            'changes.price.field' => ['required_with:changes.price', Rule::in(BulkUpdateProducts::PRICE_FIELDS)],
            'changes.price.mode' => ['required_with:changes.price', Rule::in(BulkUpdateProducts::PRICE_MODES)],
            'changes.price.value' => ['required_with:changes.price', 'decimal:0,2', 'min:-9999999999999999', 'max:9999999999999999'],
            'changes.price.round' => ['sometimes', 'nullable', Rule::in(BulkUpdateProducts::ROUNDINGS)],
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $v) {
            if (is_array($this->input('changes')) && $this->input('changes') === []) {
                $v->errors()->add('changes', 'Choose at least one change.');
            }
            if ($this->has('changes.add_category_ids') && $this->has('changes.category_id') && $this->input('changes.category_id') === null) {
                $v->errors()->add('changes.add_category_ids', __('Choose a main category, or leave it as it is, when adding categories.'));
            }
            $price = $this->input('changes.price');
            // PC-02: cost prices only for users who may see them.
            if (is_array($price) && ($price['field'] ?? null) === 'purchase_price' && ! $this->user()?->can('products.view_cost')) {
                $v->errors()->add('changes.price.field', SaveProductRequest::COST_REFUSED);
            }
            if (is_array($price) && ($price['mode'] ?? null) === 'set' && is_numeric($price['value'] ?? null) && (float) $price['value'] < 0) {
                $v->errors()->add('changes.price.value', 'A price cannot be negative.');
            }
        });
    }
}
