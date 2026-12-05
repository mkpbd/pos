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
            'settings' => ['sometimes', 'array:receipt_header,receipt_footer,receipt_language,invoice_prefix,two_factor_policy'],
            'settings.receipt_header' => ['nullable', 'string', 'max:500'],
            'settings.receipt_footer' => ['nullable', 'string', 'max:500'],
            // BN4: the language printed sale receipts use, whatever the cashier's screen language (absent = English).
            'settings.receipt_language' => ['sometimes', 'string', Rule::in(LocaleContext::SUPPORTED)],
            'settings.invoice_prefix' => ['nullable', 'string', 'max:10', 'regex:/^[A-Z0-9\-]*$/'],
            // G1a: who must use two-factor sign-in.
            'settings.two_factor_policy' => ['sometimes', 'string', Rule::in(Organization::TWO_FACTOR_POLICIES)],
        ];
    }
}
