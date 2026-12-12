<?php

namespace App\Modules\Layaways\Presentation\Http\Requests;

use App\Modules\Shared\Domain\MobileWallet;
use Illuminate\Validation\Rule;

/**
 * LAY1: money tendered on a layaway (deposits, the pickup balance, refunds) — money methods
 * only (cash, card, mobile banking with its wallet, bank transfer / cheque with a reference).
 */
final class TendersRules
{
    public const METHODS = ['cash', 'card', 'mobile_banking', 'bank_transfer', 'cheque'];

    /**
     * @return array<string, list<mixed>>
     */
    public static function for(string $field, bool $required): array
    {
        return [
            $field => [$required ? 'required' : 'present', 'array', 'max:10'],
            "{$field}.*.method" => ['required', Rule::in(self::METHODS)],
            "{$field}.*.amount" => ['required', 'decimal:0,2', 'gt:0', 'max:9999999999999'],
            "{$field}.*.reference" => ['nullable', 'string', 'max:100', "required_if:{$field}.*.method,bank_transfer,cheque"],
            "{$field}.*.wallet" => ['nullable', Rule::enum(MobileWallet::class), "prohibited_unless:{$field}.*.method,mobile_banking"],
        ];
    }
}
