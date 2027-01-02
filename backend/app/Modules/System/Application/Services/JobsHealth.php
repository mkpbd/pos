<?php

namespace App\Modules\System\Application\Services;

use App\Modules\System\Domain\Status\HealthRules;
use App\Modules\System\Infrastructure\Console\HeartbeatCommand;
use App\Modules\System\Infrastructure\Jobs\QueueHeartbeat;
use App\Modules\System\Infrastructure\Jobs\QueueWorkerActivity;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * OPS1: whether the work behind the scenes goes on — the scheduler and the queue worker. Answers
 * `GET /health/jobs`, for an uptime monitor outside the server and for the notice in the admin.
 */
final class JobsHealth
{
    private const WATCHED_SINCE = 'system:heartbeat:watched-since';

    /**
     * @return array{scheduler: 'ok'|'fail', queue: 'ok'|'fail'}
     */
    public function checks(): array
    {
        try {
            $now = CarbonImmutable::now();
            $driver = (string) config('queue.connections.'.config('queue.default').'.driver', config('queue.default'));

            return [
                'scheduler' => $this->works(HealthRules::scheduler(self::beat(HeartbeatCommand::SCHEDULER_KEY), $now), $now),
                'queue' => $this->works(HealthRules::queue($driver, self::queueBeat(), $now), $now),
            ];
        } catch (Throwable $e) {
            Log::warning('The heartbeats could not be read.', ['exception' => $e::class]);

            return ['scheduler' => 'fail', 'queue' => 'fail'];
        }
    }

    /**
     * When a queue worker was last seen. One that works on a long job (a backup, an import) cannot
     * take the heartbeat job in the meantime, but it is there (QueueWorkerActivity).
     */
    public static function queueBeat(): ?CarbonImmutable
    {
        return Cache::get(QueueWorkerActivity::LONG_JOB_KEY) !== null ? CarbonImmutable::now() : self::beat(QueueHeartbeat::CACHE_KEY);
    }

    /**
     * No heartbeat at all: never set up, or an update has just cleared the cache. The second gets
     * time to beat again before anybody is alarmed.
     */
    public static function awaitsFirstBeat(CarbonImmutable $now): bool
    {
        $since = CarbonImmutable::parse((string) Cache::rememberForever(self::WATCHED_SINCE, fn () => $now->toIso8601String()));

        return $now->getTimestamp() - $since->getTimestamp() <= HealthRules::QUEUE_STALE_AFTER_SECONDS;
    }

    public static function beat(string $key): ?CarbonImmutable
    {
        $value = Cache::get($key);

        return is_string($value) && $value !== '' ? CarbonImmutable::parse($value) : null;
    }

    /**
     * @return 'ok'|'fail'
     */
    private function works(string $status, CarbonImmutable $now): string
    {
        // A developer's machine without a scheduler is not an alarm.
        if ($status !== 'unknown' || ! app()->isProduction()) {
            return $status === 'stale' ? 'fail' : 'ok';
        }

        return self::awaitsFirstBeat($now) ? 'ok' : 'fail';
    }
}
