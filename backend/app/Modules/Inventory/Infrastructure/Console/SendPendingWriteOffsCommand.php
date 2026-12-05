<?php

namespace App\Modules\Inventory\Infrastructure\Console;

use App\Modules\Inventory\Application\Contracts\PendingWriteOffs;
use App\Modules\Inventory\Infrastructure\Notifications\PendingWriteOffsNotification;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Localization\LocalizedText;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Persistence\AlertRun;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Throwable;

/**
 * SC6: the daily "Write-offs waiting for approval" alert (R1 alerts). Scheduled hourly; an
 * organization is handled from 08:00 in its own timezone unless `alerts.write_offs_pending` is
 * off, once per local day (claim `write_offs_pending`). Users with `inventory.approve_write_off`
 * get one in-app notification with the write-offs they may decide (their branches, not their
 * own) that have waited more than 24 hours (numbers and reasons, no cost values); users who see
 * none get nothing.
 */
class SendPendingWriteOffsCommand extends Command
{
    public const LOCAL_HOUR = 8;

    public const LISTED = 5;

    protected $signature = 'inventory:pending-write-offs {--any-hour : Ignore the 08:00 local start (manual runs)}';

    protected $description = 'Remind approvers of write-offs waiting for approval for more than a day (once a day per organization)';

    public function handle(OrganizationDirectory $organizations, UserDirectory $users, PendingWriteOffs $writeOffs, TenantContext $tenant): int
    {
        $sent = 0;
        foreach ($organizations->activeIds() as $organizationId) {
            try {
                $timezone = $organizations->summary($organizationId)['timezone'] ?? null;
                $local = CarbonImmutable::now(is_string($timezone) && $timezone !== '' ? $timezone : (string) config('app.timezone'));
                if (! $organizations->alertSettings($organizationId)['write_offs_pending'] || ($local->hour < self::LOCAL_HOUR && ! $this->option('any-hour'))) {
                    continue;
                }
                $day = $local->toDateString();
                if (AlertRun::claimed('write_offs_pending', $organizationId, $day)) {
                    continue;
                }
                $before = CarbonImmutable::now()->subDay();
                $sent += $tenant->runAs($organizationId, function () use ($organizationId, $users, $writeOffs, $before, $day) {
                    $digests = [];
                    foreach ($users->withPermission($organizationId, 'inventory.approve_write_off') as $user) {
                        if ($user instanceof TenantUser && ($rows = $writeOffs->forApprover($user, null, $before)) !== []) {
                            $digests[] = [$user, $rows];
                        }
                    }
                    if ($digests === [] || ! AlertRun::claim($organizationId, 'write_offs_pending', $organizationId, $day)) {
                        return 0;
                    }
                    $count = 0;
                    foreach ($digests as [$user, $rows]) {
                        try {
                            $user->notify(new PendingWriteOffsNotification(self::payload($rows, $day)));
                            $count++;
                        } catch (Throwable $e) {
                            report($e);
                        }
                    }

                    return $count;
                });
            } catch (Throwable $e) {
                report($e);
            }
        }

        $this->info("Sent {$sent} pending write-off alert(s).");

        return self::SUCCESS;
    }

    /**
     * @param  list<array{id: string, number: string, reason: string, created_at: string}>  $rows
     * @return array<string, mixed>
     */
    public static function payload(array $rows, string $day): array
    {
        $count = count($rows);

        return [
            'title' => new LocalizedText('notifications.write_offs_pending.title'),
            'message' => LocalizedText::choice('notifications.write_offs_pending.message', $count),
            'count' => $count,
            'items' => array_map(fn (array $r) => [
                'id' => $r['id'], 'number' => $r['number'], 'reason' => $r['reason'], 'submitted_at' => $r['created_at'],
            ], array_slice($rows, 0, self::LISTED)),
            'date' => $day,
            'link' => '/inventory/adjustments?status=pending_approval',
        ];
    }
}
