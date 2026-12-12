<?php

namespace App\Modules\Webhooks\Infrastructure\Retention;

use App\Modules\Shared\Application\Contracts\RetentionTask;
use App\Modules\Webhooks\Infrastructure\Models\WebhookDelivery;

/**
 * WH1: deletes webhook deliveries older than `pos.retention.webhook_deliveries` days
 * (POS_RETAIN_WEBHOOK_DAYS, default 30; empty or 0 = keep). Pending deliveries still being
 * retried are kept. Runs inside `pos:prune-records`; reported as `webhook_deliveries`.
 */
final class PruneWebhookDeliveries implements RetentionTask
{
    private const CHUNK = 1000;

    public function name(): string
    {
        return 'webhook_deliveries';
    }

    public function prune(bool $dryRun): ?int
    {
        $days = config('pos.retention.webhook_deliveries');
        if ($days === null || $days === '' || ! is_numeric($days) || (int) $days <= 0) {
            return null;
        }

        $old = fn () => WebhookDelivery::query()->withoutGlobalScopes()
            ->where('status', '!=', WebhookDelivery::PENDING)
            ->where('created_at', '<', now()->subDays((int) $days));
        if ($dryRun) {
            return $old()->count();
        }

        $deleted = 0;
        do {
            $batch = WebhookDelivery::query()->withoutGlobalScopes()->whereIn('id', $old()->select('id')->limit(self::CHUNK))->delete();
            $deleted += $batch;
        } while ($batch === self::CHUNK);

        return $deleted;
    }
}
