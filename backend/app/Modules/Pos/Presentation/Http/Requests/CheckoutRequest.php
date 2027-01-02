<?php

namespace App\Modules\Pos\Presentation\Http\Requests;

use App\Modules\Sales\Domain\PaymentMethod;
use App\Modules\Shared\Domain\MobileWallet;
use Illuminate\Validation\Rule;

/**
 * Checkout = a cart plus the payments taken. Payments may be split over methods, may fall
 * short of the total (the rest stays due on a customer's account) and cash may exceed it
 * (change). Serial-tracked products need one serial number per unit.
 */
class CheckoutRequest extends CartRequest
{
    public function rules(): array
    {
        return [
            ...parent::rules(),
            'lines.*.serials' => ['sometimes', 'array', 'max:1000'],
            'lines.*.serials.*' => ['string', 'max:100'],
            'payments' => ['present', 'array', 'max:10'],
            // POS1c: `exchange` is set by the server for an exchange's returned value only.
            'payments.*.method' => ['required', Rule::enum(PaymentMethod::class)->except([PaymentMethod::Exchange, PaymentMethod::Layaway])],
            'payments.*.amount' => ['required', 'decimal:0,2', 'gt:0', 'max:9999999999999'],
            // TM1: a bank transfer / cheque is nothing without its reference.
            'payments.*.reference' => ['nullable', 'string', 'max:100', 'required_if:payments.*.method,bank_transfer,cheque'],
            // WAL1: bKash / Nagad / Rocket / Upay, for mobile banking only.
            'payments.*.wallet' => ['nullable', Rule::enum(MobileWallet::class), 'prohibited_unless:payments.*.method,mobile_banking'],
            // CT1: a credit sale outside the customer's terms: a manager's PIN approval, or the
            // seller's own `sales.credit_override` used on purpose.
            'credit_approval_id' => ['sometimes', 'nullable', 'uuid'],
            'credit_override' => ['sometimes', 'boolean'],
            'held_sale_id' => ['nullable', 'uuid'],
        ];
    }
}
