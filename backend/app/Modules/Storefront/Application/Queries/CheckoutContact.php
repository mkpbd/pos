<?php

namespace App\Modules\Storefront\Application\Queries;

use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Sms\Application\Contracts\SmsSender;
use App\Modules\Storefront\Domain\CheckoutCustomFields;
use App\Modules\Storefront\Domain\CheckoutFieldLabels;

/**
 * BD1a: the contact fields of the current store's checkout, as shoppers get them — the
 * customer e-mail field (`required` | `optional` | `hidden`) and the phone check with an SMS
 * code (`off` | `cod` | `all`). The phone check is effective only while the organization
 * can send codes (SmsSender::otpReady): when SMS stops working, checkout goes on without it
 * instead of blocking every order. `phone_login`: shoppers can sign in with a code.
 * TH1: the address fields — division, postcode and how the area is entered.
 * CF1: the store's own fields.
 */
class CheckoutContact
{
    public function __construct(
        private readonly StorefrontConfig $config,
        private readonly SmsSender $sms,
        private readonly TenantContext $tenant,
    ) {}

    public function emailMode(): string
    {
        return $this->config->settings()->checkout_email ?? 'optional';
    }

    /** TH1: required | optional | hidden. */
    public function divisionMode(): string
    {
        return $this->config->settings()->checkout_division ?? 'optional';
    }

    /** TH1: optional | hidden. */
    public function postcodeMode(): string
    {
        return $this->config->settings()->checkout_postcode ?? 'optional';
    }

    /** TH1: list | text. */
    public function areaMode(): string
    {
        return $this->config->settings()->checkout_area ?? 'list';
    }

    /**
     * CF1: the store's own checkout fields.
     *
     * @return list<array{key: string, label: string, label_bn: ?string, type: string, required: bool, options: list<string>}>
     */
    public function customFields(): array
    {
        return CheckoutCustomFields::present($this->config->settings()->checkout_custom_fields);
    }

    /** CF2: optional | hidden. */
    public function notesMode(): string
    {
        return $this->config->settings()->checkout_notes ?? 'optional';
    }

    /**
     * CF2: the store's names for the standard fields.
     *
     * @return array<string, array<string, string>>
     */
    public function fieldLabels(): array
    {
        return CheckoutFieldLabels::present($this->config->settings()->checkout_field_labels);
    }

    public function phoneVerification(): string
    {
        $mode = $this->config->settings()->checkout_phone_verification ?? 'off';

        return $mode !== 'off' && $this->otpReady() ? $mode : 'off';
    }

    /**
     * Whether an order paid with `$paymentMethod` needs a checked mobile number.
     */
    public function phoneCheckNeeded(string $paymentMethod): bool
    {
        return match ($this->phoneVerification()) {
            'all' => true,
            'cod' => $paymentMethod === 'cod',
            default => false,
        };
    }

    public function phoneLogin(): bool
    {
        return $this->otpReady();
    }

    private function otpReady(): bool
    {
        return $this->sms->otpReady($this->tenant->requireOrganization());
    }
}
