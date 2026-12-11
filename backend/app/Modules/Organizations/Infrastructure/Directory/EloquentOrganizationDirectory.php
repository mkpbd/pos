<?php

namespace App\Modules\Organizations\Infrastructure\Directory;

use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Organizations\Domain\AlertSettings;
use App\Modules\Organizations\Domain\Enums\OrganizationStatus;
use App\Modules\Organizations\Infrastructure\Models\Organization;

class EloquentOrganizationDirectory implements OrganizationDirectory
{
    public function isActive(string $organizationId): bool
    {
        return Organization::query()->find($organizationId)?->isActive() ?? false;
    }

    public function activeIds(): array
    {
        return Organization::query()->where('status', OrganizationStatus::Active->value)->orderBy('created_at')->orderBy('id')->pluck('id')->all();
    }

    public function twoFactorPolicy(string $organizationId): string
    {
        $policy = Organization::query()->find($organizationId)?->settings['two_factor_policy'] ?? null;

        return in_array($policy, Organization::TWO_FACTOR_POLICIES, true) ? $policy : Organization::TWO_FACTOR_OPTIONAL;
    }

    public function alertSettings(string $organizationId): array
    {
        return AlertSettings::effective(Organization::query()->find($organizationId)?->settings['alerts'] ?? null);
    }

    public function summary(string $organizationId): ?array
    {
        $organization = Organization::query()->find($organizationId);

        return $organization === null ? null : [
            'id' => $organization->id,
            'name' => $organization->name,
            'slug' => $organization->slug,
            'base_currency' => $organization->base_currency,
            'timezone' => $organization->timezone,
            'tax_mode' => $organization->tax_mode->value,
            'status' => $organization->status->value,
            'invoice_prefix' => $organization->settings['invoice_prefix'] ?? null,
            // BR1: 'continuous' (default) or 'fiscal_year'.
            'invoice_numbering' => $organization->settings['invoice_numbering'] ?? Organization::INVOICE_NUMBERING_CONTINUOUS,
            'receipt_header' => $organization->settings['receipt_header'] ?? null,
            'receipt_footer' => $organization->settings['receipt_footer'] ?? null,
            'receipt_language' => ($organization->settings['receipt_language'] ?? null) === 'bn' ? 'bn' : 'en',
            // TM1: cash totals rounded to 0.50 / 1.00 at the till; null = no rounding.
            'cash_rounding' => $organization->settings['cash_rounding'] ?? null,
            'legal_name' => $organization->getAttribute('legal_name'),
            'tax_number' => $organization->getAttribute('tax_number'),
            'email' => $organization->getAttribute('email'),
            'phone' => $organization->getAttribute('phone'),
            'address' => $organization->getAttribute('address'),
        ];
    }
}
