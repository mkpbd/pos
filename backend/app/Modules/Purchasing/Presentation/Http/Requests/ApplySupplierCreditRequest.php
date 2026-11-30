<?php

namespace App\Modules\Purchasing\Presentation\Http\Requests;

use App\Modules\Purchasing\Application\Queries\SupplierBills;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * SC4a: `{credit_type, credit_id, allocations: [{debit_type, debit_id, amount}]}` (credit_id and
 * debit_id empty only for the opening balance).
 */
class ApplySupplierCreditRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'credit_type' => ['required', Rule::in(SupplierBills::CREDIT_TYPES)],
            'credit_id' => ['required_unless:credit_type,opening_balance', 'nullable', 'uuid'],
            ...RecordSupplierPaymentRequest::allocationRules('allocations', ['required', 'array', 'min:1', 'max:200']),
        ];
    }
}
