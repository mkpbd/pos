<?php

namespace App\Modules\Layaways\Application\Actions;

use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\Layaways\Domain\LayawayStatus;
use App\Modules\Layaways\Infrastructure\Models\Layaway;
use App\Modules\Layaways\Infrastructure\Models\LayawaySettings;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Sms\Application\Contracts\SmsSender;
use App\Modules\Storefront\Application\Queries\StorefrontConfig;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * LAY1: the `layaway_due` text to the customer of every open layaway that is due in
 * `reminder_days` days, due today, or overdue by a whole number of weeks — once per layaway
 * and day (SMS not set up or the text switched off: nothing is sent). Runs in the tenant.
 */
class SendLayawayReminders
{
    public function __construct(
        private readonly SmsSender $sms,
        private readonly CustomerDirectory $customers,
        private readonly OrganizationDirectory $organizations,
        private readonly StorefrontConfig $storefront,
    ) {}

    /** @return int the reminders queued */
    public function __invoke(string $organizationId, CarbonImmutable $today): int
    {
        if (! $this->sms->ready($organizationId) || ! $this->sms->templateEnabled($organizationId, SmsSender::LAYAWAY_DUE)) {
            return 0;
        }
        $settings = LayawaySettings::forOrganization($organizationId);
        $locale = $this->locale();
        $day = $today->toDateString();
        $sent = 0;

        Layaway::query()->where('status', LayawayStatus::Open)
            ->where('due_date', '<=', $today->addDays($settings->reminder_days)->toDateString())
            ->orderBy('id')
            ->chunkById(200, function (Collection $layaways) use ($organizationId, $settings, $today, $locale, $day, &$sent) {
                $customers = $this->customers->summaries($organizationId, $layaways->pluck('customer_id')->unique()->values()->all());
                foreach ($layaways as $layaway) {
                    /** @var Layaway $layaway */
                    $dueDay = CarbonImmutable::createFromFormat('!Y-m-d', $layaway->due_date->toDateString(), $today->getTimezone());
                    $daysLeft = (int) $today->startOfDay()->diffInDays($dueDay, false);
                    $due = $daysLeft === $settings->reminder_days || $daysLeft === 0 || ($daysLeft < 0 && (-$daysLeft) % 7 === 0);
                    $phone = BangladeshMobile::normalize($customers[$layaway->customer_id]['phone'] ?? null);
                    if (! $due || $phone === null) {
                        continue;
                    }
                    $text = $this->sms->renderTemplate($organizationId, SmsSender::LAYAWAY_DUE, $locale, [
                        'name' => $customers[$layaway->customer_id]['name'] ?? '',
                        'order' => $layaway->number,
                        'due' => Decimal::sub($layaway->total, $layaway->deposit_total, 2),
                        'date' => $layaway->due_date->toDateString(),
                    ]);
                    $sent += $this->sms->queue($organizationId, $phone, SmsSender::LAYAWAY_DUE, $text, "layaway_due:{$layaway->id}:{$day}", 'layaway', $layaway->id) === null ? 0 : 1;
                }
            });

        return $sent;
    }

    /** The store's default language (Bangla only while Bangla is on), as for digital receipts. */
    private function locale(): string
    {
        $settings = $this->storefront->settings();

        return $settings->bangla_enabled && $settings->default_locale === 'bn' ? 'bn' : 'en';
    }
}
