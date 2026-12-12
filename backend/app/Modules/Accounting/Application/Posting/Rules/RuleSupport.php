<?php

namespace App\Modules\Accounting\Application\Posting\Rules;

use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Domain\SystemAccount;
use Carbon\CarbonImmutable;
use DateTimeInterface;
use Illuminate\Support\Facades\Log;

/**
 * ACC1 §3: what every posting rule needs besides its source tables — the organization's local
 * day of an instant (journals are dated on the document's local day), the UTC instant a local
 * day starts at (for candidate scans over timestamptz columns), and the money account of a
 * payment method (unknown methods go on suspense, logged).
 */
final class RuleSupport
{
    /** @var array<string, string> */
    private array $timezones = [];

    public function __construct(private readonly AccountingSettings $settings) {}

    public function timezone(string $organizationId): string
    {
        return $this->timezones[$organizationId] ??= $this->settings->timezone($organizationId);
    }

    /** The organization's local day (Y-m-d) of a stored instant. */
    public function localDate(string $organizationId, DateTimeInterface|string $instant): string
    {
        return CarbonImmutable::parse($instant)->setTimezone($this->timezone($organizationId))->toDateString();
    }

    /** The UTC instant the organization's local day $date (Y-m-d) begins, for SQL bindings. */
    public function dayStart(string $organizationId, string $date): string
    {
        return CarbonImmutable::createFromFormat('!Y-m-d', $date, $this->timezone($organizationId))->utc()->format('Y-m-d H:i:sP');
    }

    /** A plain Y-m-d of a date column (Eloquent/Query Builder may hand back a timestamp string). */
    public function day(DateTimeInterface|string $date): string
    {
        return $date instanceof DateTimeInterface ? $date->format('Y-m-d') : substr($date, 0, 10);
    }

    /** The money account of a payment method (WAL1: and wallet of a mobile banking payment). */
    public function moneyAccount(string $method, string $sourceType, string $sourceId, ?string $wallet = null): string
    {
        $account = SystemAccount::forPaymentMethod($method, $wallet);
        if ($account === SystemAccount::SUSPENSE) {
            Log::warning('Accounting: payment method without a money account, posted to suspense.', ['method' => $method, 'source_type' => $sourceType, 'source_id' => $sourceId]);
        }

        return $account;
    }

    /**
     * The account a till tender (sale payment or return refund) lands in: money methods their
     * money account; store credit and gift cards the liabilities; loyalty points the sales
     * account (a discount: it reduces revenue); an exchange exchange_clearing (the return's
     * refund and the new sale's tender cancel out); LAY1: a layaway's deposits store_credit (the
     * customer-deposit liability its deposits were credited to).
     */
    public function tenderAccount(string $method, string $sourceType, string $sourceId, ?string $wallet = null): string
    {
        return match ($method) {
            'store_credit', 'layaway' => SystemAccount::STORE_CREDIT,
            'gift_card' => SystemAccount::GIFT_CARDS,
            'loyalty_points' => SystemAccount::SALES,
            'exchange' => SystemAccount::EXCHANGE_CLEARING,
            default => $this->moneyAccount($method, $sourceType, $sourceId, $wallet),
        };
    }
}
