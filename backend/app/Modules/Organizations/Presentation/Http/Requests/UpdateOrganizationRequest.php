<?php

namespace App\Modules\Organizations\Presentation\Http\Requests;

use App\Modules\Organizations\Domain\Enums\TaxMode;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Shared\Application\Localization\LocaleContext;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateOrganizationRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'name' => ['sometimes', 'string', 'max:255'],
            'legal_name' => ['sometimes', 'nullable', 'string', 'max:255'],
            'tax_number' => ['sometimes', 'nullable', 'string', 'max:64'],
            'email' => ['sometimes', 'nullable', 'email:rfc', 'max:255'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:32'],
            'address' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'timezone' => ['sometimes', 'timezone:all'],
            'tax_mode' => ['sometimes', Rule::enum(TaxMode::class)],
            // Base currency is fixed at creation: changing it would corrupt historical amounts.
            'base_currency' => ['prohibited'],
            'settings' => ['sometimes', 'array:receipt_header,receipt_footer,receipt_language,invoice_prefix,invoice_numbering,two_factor_policy,cash_rounding'],
            'settings.receipt_header' => ['nullable', 'string', 'max:500'],
            // TM1: round cash totals at the till to the nearest 0.50 / 1.00; null = never.
            'settings.cash_rounding' => ['nullable', 'string', Rule::in(Organization::CASH_ROUNDINGS)],
            'settings.receipt_footer' => ['nullable', 'string', 'max:500'],
            // BN4: the language printed sale receipts use, whatever the cashier's screen language (absent = English).
            'settings.receipt_language' => ['sometimes', 'string', Rule::in(LocaleContext::SUPPORTED)],
            'settings.invoice_prefix' => ['nullable', 'string', 'max:10', 'regex:/^[A-Z0-9\-]*$/'],
            // BR1: invoice numbers run on per branch, or restart each fiscal year (INV-DHK-2627-000001).
            'settings.invoice_numbering' => ['sometimes', 'string', Rule::in(Organization::INVOICE_NUMBERINGS)],
            // G1a: who must use two-factor sign-in.
            'settings.two_factor_policy' => ['sometimes', 'string', Rule::in(Organization::TWO_FACTOR_POLICIES)],
        ];
    }
}
