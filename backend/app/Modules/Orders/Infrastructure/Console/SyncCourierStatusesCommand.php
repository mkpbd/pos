<?php

namespace App\Modules\Orders\Infrastructure\Console;

use App\Modules\Orders\Application\Actions\SyncCourierShipments;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Illuminate\Console\Command;
use Throwable;

/**
 * SHIP1: reads the courier status of open parcels booked through a courier API (each at
 * most once an hour, see SyncCourierShipments) for every active organization — the backup
 * for webhooks the courier did not send. Scheduled every 30 minutes.
 */
class SyncCourierStatusesCommand extends Command
{
    protected $signature = 'orders:courier-sync {--limit=200 : parcels per organization}';

    protected $description = 'Read courier statuses of booked parcels and record deliveries and returns';

    public function handle(OrganizationDirectory $organizations, TenantContext $tenant, SyncCourierShipments $sync): int
    {
        $totals = ['checked' => 0, 'changed' => 0, 'failed' => 0];
        foreach ($organizations->activeIds() as $organizationId) {
            try {
                $counts = $tenant->runAs($organizationId, fn () => $sync->due(max(1, (int) $this->option('limit'))));
                foreach ($totals as $key => $value) {
                    $totals[$key] = $value + $counts[$key];
                }
            } catch (Throwable $e) {
                report($e);
            }
        }

        $this->info("Checked {$totals['checked']} parcel(s): {$totals['changed']} changed, {$totals['failed']} failed.");

        return self::SUCCESS;
    }
}
