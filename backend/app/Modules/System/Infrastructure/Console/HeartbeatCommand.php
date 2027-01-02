<?php

namespace App\Modules\System\Infrastructure\Console;

use App\Modules\System\Application\Actions\PerformBackup;
use App\Modules\System\Application\Services\JobsHealth;
use App\Modules\System\Application\Services\OpsAlerts;
use App\Modules\System\Domain\Status\HealthRules;
use App\Modules\System\Infrastructure\Jobs\QueueHeartbeat;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * G1b: scheduled every minute — proves the scheduler runs, and queues a tiny job that proves a
 * queue worker runs (System status → scheduler / queue).
 *
 * OPS1: a queue worker that stopped is reported by e-mail, sent directly: every other alert waits in
 * the queue. A scheduler that stopped cannot report itself; `GET /health/jobs` is for that.
 */
class HeartbeatCommand extends Command
{
    public const SCHEDULER_KEY = 'system:heartbeat:scheduler';

    /** Long, so that a worker that stopped days ago still counts as stopped, not as never seen. */
    public const REMEMBERED_FOR = 30 * 86400;

    private const QUEUE_ALERT_KEY = 'system:heartbeat:queue-alert';

    private const QUEUE_ALERT_EVERY = 12 * 3600;

    /** When the mail server did not take it, or the hourly limit of alerts was used up. */
    private const QUEUE_ALERT_RETRY = 600;

    protected $signature = 'pos:heartbeat';

    protected $description = 'Record the scheduler heartbeat, queue the queue-worker heartbeat and report a stopped queue worker';

    public function handle(JobsHealth $jobs, OpsAlerts $alerts): int
    {
        // After a pause (server off, maintenance mode, cleared cache) nobody queued a heartbeat job
        // either, so an old one says nothing about the worker: the next minute does.
        $wentOn = HealthRules::scheduler(JobsHealth::beat(self::SCHEDULER_KEY), CarbonImmutable::now()) === 'ok';
        Cache::put(self::SCHEDULER_KEY, now()->toIso8601String(), self::REMEMBERED_FOR);
        if ($wentOn) {
            $this->watchQueue($jobs, $alerts);
        }
        QueueHeartbeat::dispatch();
        rescue(fn () => PerformBackup::closeInterruptedRuns());

        return self::SUCCESS;
    }

    private function watchQueue(JobsHealth $jobs, OpsAlerts $alerts): void
    {
        if ($jobs->checks()['queue'] === 'ok') {
            Cache::forget(self::QUEUE_ALERT_KEY);

            return;
        }
        if (! Cache::add(self::QUEUE_ALERT_KEY, true, self::QUEUE_ALERT_EVERY)) {
            return;
        }

        $last = JobsHealth::beat(QueueHeartbeat::CACHE_KEY);
        $sent = false;
        try {
            $sent = $alerts->send('queue', 'Background jobs have stopped', [
                'No queue worker has run a job since '.($last?->toIso8601String() ?? 'the last update of the server').'.',
                'E-mails, SMS, imports, order updates to couriers and reports wait until it runs again. Nothing is lost.',
                'Restart the queue worker on the server (supervisorctl status, or systemctl status "pos-worker@*").',
            ], OpsAlerts::adminUrl('system-status'), 'Open system status', now: true);
        } catch (Throwable $e) {
            Log::error('The alert about the stopped queue worker could not be sent.', ['exception' => $e::class]);
        }
        if (! $sent) {
            Cache::put(self::QUEUE_ALERT_KEY, true, self::QUEUE_ALERT_RETRY);
        }
    }
}
