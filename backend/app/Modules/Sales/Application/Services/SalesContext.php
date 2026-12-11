<?php

namespace App\Modules\Sales\Application\Services;

use App\Modules\Accounting\Application\Contracts\FiscalCalendar;
use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Sales\Domain\PaymentSettlement;
use App\Modules\Sales\Domain\TaxMode;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Validation\ValidationException;

/**
 * Lookups every sales operation needs: organization settings and a usable customer.
 */
class SalesContext
{
    /** @var array<string, mixed>|null */
    private ?array $organization = null;

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly OrganizationDirectory $organizations,
        private readonly CustomerDirectory $customers,
        private readonly FiscalCalendar $fiscal,
    ) {}

    public function organizationId(): string
    {
        return $this->tenant->requireOrganization();
    }

    /**
     * @return array<string, mixed>
     */
    public function organization(): array
    {
        return $this->organization ??= $this->organizations->summary($this->organizationId()) ?? [];
    }

    public function currency(): string
    {
        return $this->organization()['base_currency'] ?? config('pos.default_currency');
    }

    public function taxMode(): TaxMode
    {
        return TaxMode::tryFrom((string) ($this->organization()['tax_mode'] ?? '')) ?? TaxMode::Exclusive;
    }

    public function invoicePrefix(): string
    {
        return filled($this->organization()['invoice_prefix'] ?? null) ? $this->organization()['invoice_prefix'] : 'INV-';
    }

    /** BR1: invoice numbers restart each fiscal year ('fiscal_year') or run on ('continuous', default). */
    public function numbersPerFiscalYear(): bool
    {
        return ($this->organization()['invoice_numbering'] ?? null) === 'fiscal_year';
    }

    /**
     * BR1: the fiscal year today falls in (organization timezone): its first day and the label
     * printed in invoice numbers — "2026" when the year starts in January, "2627" for July 2026 – June 2027.
     *
     * @return array{start: string, label: string}
     */
    public function fiscalYear(): array
    {
        $timezone = $this->organization()['timezone'] ?? null;
        $today = CarbonImmutable::now(is_string($timezone) && $timezone !== '' ? $timezone : config('app.timezone'))->toDateString();
        $start = CarbonImmutable::createFromFormat('!Y-m-d', $this->fiscal->fiscalYearStart($this->organizationId(), $today));

        return [
            'start' => $start->toDateString(),
            'label' => $start->month === 1 ? $start->format('Y') : $start->format('y').$start->addYear()->format('y'),
        ];
    }

    /** TM1: the increment cash totals are rounded to (0.50 / 1.00), or null when the shop does not round. */
    public function cashRounding(): ?string
    {
        $value = $this->organization()['cash_rounding'] ?? null;

        return in_array($value, PaymentSettlement::ROUNDINGS, true) ? $value : null;
    }

    /**
     * @return array{id: string, code: string, name: string, phone: ?string, is_active: bool, archived: bool, credit_limit: string, opening_balance: string, group_discount_percent: string}
     *
     * @throws ValidationException
     */
    public function requireActiveCustomer(string $customerId): array
    {
        $customer = $this->customers->find($customerId, $this->organizationId());
        if ($customer === null || $customer['archived']) {
            throw ValidationException::withMessages(['customer_id' => ['The selected customer does not exist.']]);
        }
        if (! $customer['is_active']) {
            throw ValidationException::withMessages(['customer_id' => [__(':customer is inactive.', ['customer' => $customer['name']])]]);
        }

        return $customer;
    }
}
