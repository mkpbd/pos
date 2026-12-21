<?php

namespace App\Modules\Cms\Tests\Feature;

use App\Modules\Cms\Application\Actions\NewsletterCampaigns;
use App\Modules\Cms\Application\Actions\NewsletterSubscriptions;
use App\Modules\Cms\Domain\SubscriberStatus;
use App\Modules\Cms\Infrastructure\Jobs\SendNewsletterCampaignJob;
use App\Modules\Cms\Infrastructure\Models\NewsletterCampaign;
use App\Modules\Cms\Infrastructure\Models\NewsletterSubscriber;
use App\Modules\Cms\Infrastructure\Notifications\NewsletterCampaignMail;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Mockery\MockInterface;
use RuntimeException;
use Tests\TestCase;
use Throwable;

/**
 * Audit CM-01: a send whose job fails becomes `failed` (it stayed `sending` for ever) and can be
 * resumed after the last subscriber reached, so nobody gets the campaign twice.
 */
class NewsletterResumeTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    protected function tearDown(): void
    {
        NewsletterCampaigns::$chunkSize = 200;
        parent::tearDown();
    }

    /**
     * @return array{organization: Organization, admin: User}
     */
    private function store(string $name, string $host): array
    {
        $tenant = $this->provisionTenant($name);
        $this->actingAsUser($tenant['admin']);
        $this->postJson('/api/v1/storefront/domains', ['host' => $host])->assertCreated();
        $this->patchJson('/api/v1/storefront/settings', ['site_name' => $name, 'is_enabled' => true])->assertOk();

        return $tenant;
    }

    /**
     * @param  list<string>  $emails
     * @return list<string> the addresses in id order (the order they are mailed in)
     */
    private function subscribers(Organization $organization, array $emails): array
    {
        $this->inTenant($organization, fn () => array_map(fn (string $e) => NewsletterSubscriber::query()->create(['email' => $e, 'status' => SubscriberStatus::Subscribed]), $emails));

        return NewsletterSubscriber::query()->withoutGlobalScopes()->where('organization_id', $organization->id)->orderBy('id')->pluck('email')->all();
    }

    /**
     * @return list<string> addresses that got a (non-test) copy, in send order
     */
    private function recipients(): array
    {
        $to = [];
        Notification::sent(new AnonymousNotifiable, NewsletterCampaignMail::class, function (NewsletterCampaignMail $n, array $channels, AnonymousNotifiable $notifiable) use (&$to) {
            if (! $n->test) {
                $to[] = $notifiable->routes['mail'];
            }

            return true;
        });

        return $to;
    }

    /** Runs the queued job as a worker would: failed() when handle() throws. */
    private function work(SendNewsletterCampaignJob $job): void
    {
        try {
            app()->call([$job, 'handle']);
        } catch (Throwable $e) {
            $job->failed($e);
        }
    }

    public function test_a_failed_send_stops_as_failed_and_resumes_after_the_last_subscriber_reached(): void
    {
        ['organization' => $org] = $this->store('Berry Kids', 'berry.test');
        Notification::fake();
        Queue::fake();
        NewsletterCampaigns::$chunkSize = 2;
        $order = $this->subscribers($org, ['a@x.test', 'b@x.test', 'c@x.test', 'd@x.test', 'e@x.test']);
        $id = $this->postJson('/api/v1/newsletter/campaigns', ['subject' => 'Eid', 'body' => 'Hi'])->assertCreated()->json('data.id');

        // The third mail cannot be queued the first time (an outage).
        $third = NewsletterSubscriber::query()->withoutGlobalScopes()->where('email', $order[2])->value('id');
        $calls = 0;
        $this->partialMock(NewsletterSubscriptions::class, function (MockInterface $mock) use ($third, &$calls) {
            $mock->shouldReceive('signedUnsubscribeUrl')->andReturnUsing(function (string $site, string $subscriberId) use ($third, &$calls) {
                if ($subscriberId === $third && $calls++ === 0) {
                    throw new RuntimeException('mail queue down');
                }

                return $site.'/unsubscribe/'.$subscriberId;
            });
        });

        $this->postJson("/api/v1/newsletter/campaigns/{$id}/send")->assertStatus(202)->assertJsonPath('data.status', 'sending');
        $jobs = Queue::pushed(SendNewsletterCampaignJob::class);
        $this->assertCount(1, $jobs);
        $this->work($jobs->first());

        $this->getJson("/api/v1/newsletter/campaigns/{$id}")->assertOk()
            ->assertJsonPath('data.status', 'failed')->assertJsonPath('data.sent_count', 2)->assertJsonPath('data.recipients_count', 5);
        $this->assertSame([$order[0], $order[1]], $this->recipients());
        $this->assertDatabaseHas('audit_logs', ['action' => 'newsletter_campaign.failed', 'subject_id' => $id, 'organization_id' => $org->id]);
        $this->assertSame(['failed'], $this->getJson('/api/v1/newsletter/campaigns?status=failed')->assertOk()->json('data.*.status'));
        // Still not a draft: no editing, deleting or sending again.
        $this->postJson("/api/v1/newsletter/campaigns/{$id}/send")->assertStatus(422)->assertJsonPath('error.code', 'CAMPAIGN_NOT_DRAFT');
        $this->deleteJson("/api/v1/newsletter/campaigns/{$id}")->assertStatus(422)->assertJsonPath('error.code', 'CAMPAIGN_NOT_DRAFT');

        // Resume: the rest, each once.
        $this->postJson("/api/v1/newsletter/campaigns/{$id}/resume")->assertStatus(202)->assertJsonPath('data.status', 'sending');
        $this->assertDatabaseHas('audit_logs', ['action' => 'newsletter_campaign.resumed', 'subject_id' => $id]);
        $jobs = Queue::pushed(SendNewsletterCampaignJob::class);
        $this->assertCount(2, $jobs);
        $this->work($jobs->last());

        $this->getJson("/api/v1/newsletter/campaigns/{$id}")->assertOk()
            ->assertJsonPath('data.status', 'sent')->assertJsonPath('data.sent_count', 5);
        $this->assertSame($order, $this->recipients());
        $last = NewsletterCampaign::query()->withoutGlobalScopes()->whereKey($id)->value('last_subscriber_id');
        $this->assertSame(NewsletterSubscriber::query()->withoutGlobalScopes()->where('email', $order[4])->value('id'), $last);
    }

    public function test_only_a_failed_campaign_of_ones_own_organization_can_be_resumed_by_content_staff(): void
    {
        ['organization' => $org, 'admin' => $admin] = $this->store('Berry Kids', 'berry.test');
        Notification::fake();
        Queue::fake();
        $this->subscribers($org, ['a@x.test']);
        $draft = $this->postJson('/api/v1/newsletter/campaigns', ['subject' => 'Draft', 'body' => 'Hi'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/newsletter/campaigns/{$draft}/resume")->assertStatus(422)->assertJsonPath('error.code', 'CAMPAIGN_NOT_FAILED');

        $sending = $this->postJson('/api/v1/newsletter/campaigns', ['subject' => 'Sending', 'body' => 'Hi'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/newsletter/campaigns/{$sending}/send")->assertStatus(202);
        $this->postJson("/api/v1/newsletter/campaigns/{$sending}/resume")->assertStatus(422)->assertJsonPath('error.code', 'CAMPAIGN_NOT_FAILED');

        // A failure only ever turns `sending` into `failed`.
        $this->inTenant($org, fn () => app(NewsletterCampaigns::class)->markFailed($draft, 'test'));
        $this->getJson("/api/v1/newsletter/campaigns/{$draft}")->assertJsonPath('data.status', 'draft');
        $this->inTenant($org, fn () => app(NewsletterCampaigns::class)->markFailed($sending, 'test'));
        $this->getJson("/api/v1/newsletter/campaigns/{$sending}")->assertJsonPath('data.status', 'failed');

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier));
        $this->postJson("/api/v1/newsletter/campaigns/{$sending}/resume")->assertForbidden();

        $other = $this->provisionTenant('Other Shop');
        $this->actingAsUser($other['admin']);
        $this->postJson("/api/v1/newsletter/campaigns/{$sending}/resume")->assertNotFound();

        $this->actingAsUser($admin);
        $this->postJson("/api/v1/newsletter/campaigns/{$sending}/resume")->assertStatus(202)->assertJsonPath('data.status', 'sending');
        $this->assertCount(2, Queue::pushed(SendNewsletterCampaignJob::class));
    }

    public function test_the_job_fails_on_timeout_instead_of_being_retried(): void
    {
        $job = new SendNewsletterCampaignJob('id', 'org');
        $this->assertSame([1, true], [$job->tries, $job->failOnTimeout]);
    }
}
