<?php

namespace App\Modules\Loyalty\Infrastructure\Console;

use App\Modules\Loyalty\Application\Actions\RunLoyaltyDay;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Persistence\AlertRun;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Throwable;

/**
 * LOY2: scheduled hourly. Per organization and local day: expired points are written off
 * (claim `loyalty_expiry`, any hour) and birthday points credited from 09:00 local (claim
 * `loyalty_birthday`), so the birthday text does not arrive at midnight.
 */
class LoyaltyDailyCommand extends Command
{
    public const BIRTHDAY_HOUR = 9;

    protected $signature = 'loyalty:daily {--any-hour : Ignore the 09:00 local start for birthdays (manual runs)}';

    protected $description = 'Expire old loyalty points and credit birthday points (once per organization and day)';

    public function handle(OrganizationDirectory $organizations, TenantContext $tenant, RunLoyaltyDay $day): int
    {
        $expired = 0;
        $birthdays = 0;
        foreach ($organizations->activeIds() as $organizationId) {
            try {
                $timezone = $organizations->summary($organizationId)['timezone'] ?? null;
                $local = CarbonImmutable::now(is_string($timezone) && $timezone !== '' ? $timezone : (string) config('app.timezone'));
                $date = $local->toDateString();
                if (AlertRun::claim($organizationId, 'loyalty_expiry', $organizationId, $date)) {
                    $expired += $tenant->runAs($organizationId, fn () => $day->expire($organizationId, $local));
                }
                if (($local->hour >= self::BIRTHDAY_HOUR || $this->option('any-hour')) && AlertRun::claim($organizationId, 'loyalty_birthday', $organizationId, $date)) {
                    $birthdays += $tenant->runAs($organizationId, fn () => $day->birthdays($organizationId, $local));
                }
            } catch (Throwable $e) {
                report($e);
            }
        }

        $this->info("Expired points on {$expired} account(s); credited {$birthdays} birthday(s).");

        return self::SUCCESS;
    }
}
