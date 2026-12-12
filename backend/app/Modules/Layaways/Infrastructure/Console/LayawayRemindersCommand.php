<?php

namespace App\Modules\Layaways\Infrastructure\Console;

use App\Modules\Layaways\Application\Actions\SendLayawayReminders;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Persistence\AlertRun;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Throwable;

/**
 * LAY1: layaway due reminders. Scheduled hourly; each organization is handled from 10:00 in
 * its own timezone, once per local day (claim `layaway_due`).
 */
class LayawayRemindersCommand extends Command
{
    public const LOCAL_HOUR = 10;

    protected $signature = 'layaways:reminders {--any-hour : Ignore the 10:00 local start (manual runs)}';

    protected $description = 'Text customers whose layaway is due soon or overdue (once per organization and day)';

    public function handle(OrganizationDirectory $organizations, TenantContext $tenant, SendLayawayReminders $remind): int
    {
        $sent = 0;
        foreach ($organizations->activeIds() as $organizationId) {
            try {
                $timezone = $organizations->summary($organizationId)['timezone'] ?? null;
                $local = CarbonImmutable::now(is_string($timezone) && $timezone !== '' ? $timezone : (string) config('app.timezone'));
                if ($local->hour < self::LOCAL_HOUR && ! $this->option('any-hour')) {
                    continue;
                }
                if (! AlertRun::claim($organizationId, 'layaway_due', $organizationId, $local->toDateString())) {
                    continue;
                }
                $sent += $tenant->runAs($organizationId, fn () => $remind($organizationId, $local->startOfDay()));
            } catch (Throwable $e) {
                report($e);
            }
        }

        $this->info("Queued {$sent} layaway reminder(s).");

        return self::SUCCESS;
    }
}
