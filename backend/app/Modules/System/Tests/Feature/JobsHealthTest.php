<?php

namespace App\Modules\System\Tests\Feature;

use App\Modules\System\Infrastructure\Console\HeartbeatCommand;
use App\Modules\System\Infrastructure\Jobs\QueueHeartbeat;
use App\Modules\System\Infrastructure\Notifications\OpsAlertNotification;
use Illuminate\Contracts\Queue\Job;
use Illuminate\Queue\Events\JobAttempted;
use Illuminate\Queue\Events\JobProcessing;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Mockery;
use RuntimeException;
use Tests\TestCase;

/**
 * OPS1: the alarm for a scheduler or a queue worker that stopped.
 */
class JobsHealthTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database', 'pos.ops_alert_emails' => ['ops@example.com']]);
        $this->travelTo(now()->startOfMinute());
    }

    private function beat(string $key, int $secondsAgo): void
    {
        Cache::put($key, now()->subSeconds($secondsAgo)->toIso8601String());
    }

    private function inProduction(): void
    {
        $this->app['env'] = 'production';
    }

    public function test_jobs_health_answers_200_while_both_run(): void
    {
        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 180);
        $this->beat(QueueHeartbeat::CACHE_KEY, 300);

        $this->getJson('/api/v1/health/jobs')->assertOk()
            ->assertJsonPath('data', ['status' => 'ok', 'checks' => ['scheduler' => 'ok', 'queue' => 'ok']]);
    }

    public function test_jobs_health_answers_503_and_names_what_stopped(): void
    {
        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 10);
        $this->beat(QueueHeartbeat::CACHE_KEY, 301);
        $this->getJson('/api/v1/health/jobs')->assertStatus(503)
            ->assertJsonPath('data.checks', ['scheduler' => 'ok', 'queue' => 'fail']);

        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 181);
        $this->beat(QueueHeartbeat::CACHE_KEY, 10);
        $this->getJson('/api/v1/health/jobs')->assertStatus(503)
            ->assertJsonPath('data.checks', ['scheduler' => 'fail', 'queue' => 'ok']);

        // The check a load balancer uses stays green: the shop itself works.
        $this->getJson('/api/v1/health')->assertOk();
    }

    public function test_a_server_where_they_never_ran_fails_after_five_minutes_in_production_only(): void
    {
        $this->getJson('/api/v1/health/jobs')->assertOk();

        $this->inProduction();
        $this->getJson('/api/v1/health/jobs')->assertOk();
        $this->travel(300)->seconds();
        $this->getJson('/api/v1/health/jobs')->assertOk();
        $this->travel(1)->seconds();
        $this->getJson('/api/v1/health/jobs')->assertStatus(503);
    }

    public function test_an_unreadable_cache_counts_as_stopped(): void
    {
        Cache::shouldReceive('get')->andThrow(new RuntimeException('redis is down at 10.0.0.5'));

        $response = $this->getJson('/api/v1/health/jobs')->assertStatus(503);
        $this->assertStringNotContainsString('10.0.0.5', $response->getContent());
    }

    public function test_a_stopped_queue_worker_is_reported_directly_and_once(): void
    {
        Queue::fake();
        Notification::fake();
        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 60);
        $this->beat(QueueHeartbeat::CACHE_KEY, 301);

        $this->artisan('pos:heartbeat')->assertSuccessful();
        $this->travel(1)->minutes();
        $this->artisan('pos:heartbeat')->assertSuccessful();

        Notification::assertSentOnDemandTimes(OpsAlertNotification::class, 1);
        Queue::assertPushed(QueueHeartbeat::class, 2);
        $this->assertSame(now()->toIso8601String(), Cache::get(HeartbeatCommand::SCHEDULER_KEY));
    }

    public function test_the_report_does_not_wait_in_the_queue_it_reports(): void
    {
        Queue::fake();
        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 60);
        $this->beat(QueueHeartbeat::CACHE_KEY, 301);

        $this->artisan('pos:heartbeat')->assertSuccessful();

        Queue::assertCount(1);
        $sent = $this->app['mailer']->getSymfonyTransport()->messages();
        $this->assertCount(1, $sent);
        $this->assertStringContainsString('Background jobs have stopped', $sent[0]->getOriginalMessage()->getSubject());
    }

    public function test_a_worker_that_stops_again_is_reported_again(): void
    {
        Queue::fake();
        Notification::fake();
        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 60);
        $this->beat(QueueHeartbeat::CACHE_KEY, 301);
        $this->artisan('pos:heartbeat');
        $this->beat(QueueHeartbeat::CACHE_KEY, 5);
        $this->artisan('pos:heartbeat');
        $this->beat(QueueHeartbeat::CACHE_KEY, 301);
        $this->artisan('pos:heartbeat');

        Notification::assertSentOnDemandTimes(OpsAlertNotification::class, 2);
    }

    public function test_a_worker_that_was_never_seen_or_runs_inside_requests_is_not_reported(): void
    {
        Queue::fake();
        Notification::fake();
        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 60);
        $this->artisan('pos:heartbeat')->assertSuccessful();

        config(['queue.default' => 'sync']);
        $this->beat(QueueHeartbeat::CACHE_KEY, 4000);
        $this->artisan('pos:heartbeat')->assertSuccessful();

        Notification::assertNothingSent();
    }

    public function test_a_pause_of_the_whole_server_is_not_taken_for_a_stopped_worker(): void
    {
        Queue::fake();
        Notification::fake();
        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 1200);
        $this->beat(QueueHeartbeat::CACHE_KEY, 1200);

        $this->artisan('pos:heartbeat')->assertSuccessful();
        Notification::assertNothingSent();

        // A minute later the heartbeat job has had its chance, and nobody took it.
        $this->travel(1)->minutes();
        $this->artisan('pos:heartbeat')->assertSuccessful();
        Notification::assertSentOnDemandTimes(OpsAlertNotification::class, 1);
    }

    public function test_a_worker_that_does_not_come_back_after_an_update_is_reported(): void
    {
        Queue::fake();
        Notification::fake();
        $this->inProduction();

        // The update cleared the cache: no heartbeat of either. The watch starts a minute later.
        for ($minute = 0; $minute <= 8; $minute++) {
            $this->artisan('pos:heartbeat')->assertSuccessful();
            Notification::assertSentOnDemandTimes(OpsAlertNotification::class, $minute <= 6 ? 0 : 1);
            $this->travel(1)->minutes();
        }
    }

    public function test_a_report_that_could_not_be_sent_is_tried_again_after_ten_minutes(): void
    {
        Queue::fake();
        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 60);
        $this->beat(QueueHeartbeat::CACHE_KEY, 301);
        config(['mail.default' => 'broken', 'mail.mailers.broken' => ['transport' => 'smtp', 'host' => '127.0.0.1', 'port' => 1, 'timeout' => 1]]);
        $this->artisan('pos:heartbeat')->assertSuccessful();

        config(['mail.default' => 'array']);
        $sent = fn () => $this->app['mail.manager']->mailer('array')->getSymfonyTransport()->messages()->count();
        for ($minute = 1; $minute <= 9; $minute++) {
            $this->travel(1)->minutes();
            $this->artisan('pos:heartbeat')->assertSuccessful();
        }
        $this->assertSame(0, $sent());

        $this->travel(61)->seconds();
        $this->artisan('pos:heartbeat')->assertSuccessful();
        $this->assertSame(1, $sent());
    }

    public function test_a_busy_worker_counts_as_running(): void
    {
        $job = fn (?int $timeout) => Mockery::mock(Job::class, ['timeout' => $timeout, 'payload' => []]);
        $queue = fn () => $this->getJson('/api/v1/health/jobs')->json('data.checks.queue');
        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 10);
        $this->beat(QueueHeartbeat::CACHE_KEY, 400);
        $this->assertSame('fail', $queue());

        // Runs inside a request or a command: says nothing about the worker.
        event(new JobProcessing('sync', $job(null)));
        $this->assertSame('fail', $queue());

        // Any job of the worker counts, also while the heartbeat job waits behind thousands of others.
        event(new JobProcessing('database', $job(null)));
        $this->assertSame('ok', $queue());

        // A backup that takes half an hour: no other job is started in the meantime.
        $this->travel(10)->minutes();
        event(new JobProcessing('database', $backup = $job(3900)));
        $this->travel(30)->minutes();
        $this->beat(HeartbeatCommand::SCHEDULER_KEY, 10);
        $this->assertSame('ok', $queue());

        event(new JobAttempted('database', $backup));
        $this->assertSame('fail', $queue());
    }
}
