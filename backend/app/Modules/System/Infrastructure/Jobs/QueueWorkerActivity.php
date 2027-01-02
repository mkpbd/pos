<?php

namespace App\Modules\System\Infrastructure\Jobs;

use App\Modules\System\Domain\Status\HealthRules;
use App\Modules\System\Infrastructure\Console\HeartbeatCommand;
use Illuminate\Queue\Events\JobAttempted;
use Illuminate\Queue\Events\JobProcessing;
use Illuminate\Support\Facades\Cache;

/**
 * OPS1: any job shows that a queue worker runs, not only the heartbeat job: behind a newsletter to
 * thousands of people, or a backup that takes an hour, the heartbeat job waits its turn, and a busy
 * worker must not be reported as a stopped one.
 */
final class QueueWorkerActivity
{
    public const LONG_JOB_KEY = 'system:heartbeat:queue-long-job';

    private const SEEN_KEY = 'system:heartbeat:queue-seen';

    public function started(JobProcessing $event): void
    {
        if (! self::byWorker($event->connectionName)) {
            return;
        }

        rescue(function () use ($event) {
            if (Cache::add(self::SEEN_KEY, true, 60)) {
                Cache::put(QueueHeartbeat::CACHE_KEY, now()->toIso8601String(), HeartbeatCommand::REMEMBERED_FOR);
            }
            if ($event->job->timeout() > HealthRules::QUEUE_STALE_AFTER_SECONDS) {
                // At most as long as the job may run: a worker that dies in it is missed after that.
                Cache::put(self::LONG_JOB_KEY, true, $event->job->timeout());
            }
        }, report: false);
    }

    public function ended(JobAttempted $event): void
    {
        if (self::byWorker($event->connectionName) && $event->job->timeout() > HealthRules::QUEUE_STALE_AFTER_SECONDS) {
            rescue(fn () => Cache::forget(self::LONG_JOB_KEY), report: false);
        }
    }

    /**
     * Not a job that runs inside a web request or a command (dispatchSync).
     */
    private static function byWorker(string $connection): bool
    {
        return $connection === config('queue.default') && config("queue.connections.{$connection}.driver") !== 'sync';
    }
}
