<?php

namespace App\Modules\Cms\Application\Actions;

use App\Modules\Cms\Domain\CampaignStatus;
use App\Modules\Cms\Domain\SubscriberStatus;
use App\Modules\Cms\Infrastructure\Jobs\SendNewsletterCampaignJob;
use App\Modules\Cms\Infrastructure\Models\NewsletterCampaign;
use App\Modules\Cms\Infrastructure\Models\NewsletterSubscriber;
use App\Modules\Cms\Infrastructure\Notifications\NewsletterCampaignMail;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Storefront\Application\Queries\StorefrontConfig;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;

/**
 * BD2b: newsletter campaigns. Drafts are edited and deleted freely; sending flips the draft to
 * `sending` under a row lock (so it happens once) and a job mails every confirmed subscriber
 * in chunks, then marks it `sent`. Pending and unsubscribed addresses never get a campaign.
 * CM-01: delivery records the last subscriber mailed; a failed job marks the campaign `failed`,
 * and resume() continues after that subscriber, so nobody gets it twice.
 */
class NewsletterCampaigns
{
    /** Subscribers loaded (and mails queued) per round; tests lower it. */
    public static int $chunkSize = 200;

    public function __construct(
        private readonly AuditTrail $audit,
        private readonly TenantContext $tenant,
        private readonly OrganizationDirectory $organizations,
        private readonly StorefrontConfig $storefront,
        private readonly NewsletterSubscriptions $subscriptions,
    ) {}

    /**
     * @param  array{subject?: string, body?: string}  $attributes  validated
     */
    public function save(NewsletterCampaign $campaign, array $attributes, string $actorId): NewsletterCampaign
    {
        return DB::transaction(function () use ($campaign, $attributes, $actorId) {
            if (! $campaign->exists) {
                $campaign->fill([...$attributes, 'created_by' => $actorId])->save();
                $this->audit->record('newsletter_campaign.created', $campaign, [], ['subject' => $campaign->subject]);

                return $campaign;
            }

            $campaign = $this->lockedDraft($campaign);
            $before = $campaign->only(['subject', 'body']);
            $campaign->fill($attributes)->save();
            [$old, $new] = Changes::between($before, $campaign->only(['subject', 'body']));
            if ($new !== []) {
                $this->audit->record('newsletter_campaign.updated', $campaign, $old, $new);
            }

            return $campaign;
        });
    }

    public function delete(NewsletterCampaign $campaign): void
    {
        DB::transaction(function () use ($campaign) {
            $campaign = $this->lockedDraft($campaign);
            $campaign->delete();
            $this->audit->record('newsletter_campaign.deleted', $campaign, ['subject' => $campaign->subject]);
        });
    }

    /**
     * One copy, marked "[Test]", to $email (not necessarily a subscriber).
     */
    public function sendTest(NewsletterCampaign $campaign, string $email): void
    {
        Notification::route('mail', $email)->notify(new NewsletterCampaignMail(
            $this->storeName(), $campaign->subject, $campaign->body, null, test: true,
        ));
        $this->audit->record('newsletter_campaign.test_sent', $campaign, [], ['to' => self::mask($email)]);
    }

    /**
     * Starts sending a draft to the confirmed subscribers (`CAMPAIGN_NOT_DRAFT` when it already
     * started, `NO_SUBSCRIBERS` when nobody would get it).
     */
    public function send(NewsletterCampaign $campaign, string $actorId): NewsletterCampaign
    {
        $id = DB::transaction(function () use ($campaign, $actorId) {
            $campaign = $this->lockedDraft($campaign);
            $recipients = NewsletterSubscriber::query()->where('status', SubscriberStatus::Subscribed)->count();
            if ($recipients === 0) {
                throw new BusinessRuleViolation('NO_SUBSCRIBERS', 'There are no confirmed subscribers to send this campaign to.');
            }

            $campaign->update(['status' => CampaignStatus::Sending, 'recipients_count' => $recipients, 'sent_by' => $actorId]);
            $this->audit->record('newsletter_campaign.sent', $campaign, ['status' => CampaignStatus::Draft->value], ['status' => CampaignStatus::Sending->value, 'recipients_count' => $recipients]);
            SendNewsletterCampaignJob::dispatch($campaign->id, $campaign->organization_id)->afterCommit();

            return $campaign->id;
        });

        return NewsletterCampaign::query()->findOrFail($id);
    }

    /**
     * CM-01: restarts a `failed` send (`CAMPAIGN_NOT_FAILED` otherwise). The job continues after
     * the last subscriber reached; `recipients_count` stays as counted when sending started.
     */
    public function resume(NewsletterCampaign $campaign, string $actorId): NewsletterCampaign
    {
        $id = DB::transaction(function () use ($campaign, $actorId) {
            $locked = NewsletterCampaign::query()->whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            if ($locked->status !== CampaignStatus::Failed) {
                throw new BusinessRuleViolation('CAMPAIGN_NOT_FAILED', 'Only a campaign whose sending stopped can be resumed.');
            }

            $locked->update(['status' => CampaignStatus::Sending]);
            $this->audit->record('newsletter_campaign.resumed', $locked, ['status' => CampaignStatus::Failed->value], ['status' => CampaignStatus::Sending->value, 'sent_count' => $locked->sent_count, 'resumed_by' => $actorId]);
            SendNewsletterCampaignJob::dispatch($locked->id, $locked->organization_id)->afterCommit();

            return $locked->id;
        });

        return NewsletterCampaign::query()->findOrFail($id);
    }

    /**
     * CM-01: the job failed — a `sending` campaign becomes `failed` (it can be resumed).
     */
    public function markFailed(string $campaignId, string $reason): void
    {
        DB::transaction(function () use ($campaignId, $reason) {
            $campaign = NewsletterCampaign::query()->whereKey($campaignId)->lockForUpdate()->first();
            if ($campaign === null || $campaign->status !== CampaignStatus::Sending) {
                return;
            }
            $campaign->update(['status' => CampaignStatus::Failed]);
            $this->audit->record('newsletter_campaign.failed', $campaign, ['status' => CampaignStatus::Sending->value], [
                'status' => CampaignStatus::Failed->value,
                'sent_count' => $campaign->sent_count,
                'reason' => Str::limit($reason, 200),
            ]);
        });
    }

    /**
     * The job's work: queue one mail per confirmed subscriber in id order, after the last one
     * already mailed (CM-01: a resume), then mark the campaign sent. Each mail moves
     * `sent_count` and `last_subscriber_id`, so a failure loses at most the mail being queued.
     * Does nothing unless the campaign is `sending`.
     */
    public function deliver(string $campaignId): void
    {
        $campaign = NewsletterCampaign::query()->find($campaignId);
        if ($campaign === null || $campaign->status !== CampaignStatus::Sending) {
            return;
        }

        $site = rtrim($this->storefront->primaryUrl() ?? (string) config('app.url'), '/');
        $store = $this->storeName();
        $sent = $campaign->sent_count;

        NewsletterSubscriber::query()->where('status', SubscriberStatus::Subscribed)
            ->when($campaign->last_subscriber_id, fn (Builder $q, string $last) => $q->where('id', '>', $last))
            ->select(['id', 'email'])
            ->chunkById(self::$chunkSize, function (Collection $subscribers) use ($campaign, $site, $store, &$sent) {
                foreach ($subscribers as $subscriber) {
                    Notification::route('mail', $subscriber->email)->notify(new NewsletterCampaignMail(
                        $store, $campaign->subject, $campaign->body, $this->subscriptions->signedUnsubscribeUrl($site, $subscriber->id),
                    ));
                    $sent++;
                    NewsletterCampaign::query()->whereKey($campaign->id)->update(['sent_count' => $sent, 'last_subscriber_id' => $subscriber->id]);
                }
            });

        $campaign->update(['status' => CampaignStatus::Sent, 'sent_count' => $sent, 'sent_at' => now()]);
    }

    /**
     * @return array{confirmed: int, pending: int, unsubscribed: int}
     */
    public function subscriberSummary(): array
    {
        $counts = NewsletterSubscriber::query()->toBase()->selectRaw('status, count(*) as total')->groupBy('status')->pluck('total', 'status');

        return [
            'confirmed' => (int) ($counts[SubscriberStatus::Subscribed->value] ?? 0),
            'pending' => (int) ($counts[SubscriberStatus::Pending->value] ?? 0),
            'unsubscribed' => (int) ($counts[SubscriberStatus::Unsubscribed->value] ?? 0),
        ];
    }

    private function lockedDraft(NewsletterCampaign $campaign): NewsletterCampaign
    {
        $locked = NewsletterCampaign::query()->whereKey($campaign->id)->lockForUpdate()->firstOrFail();
        if ($locked->status !== CampaignStatus::Draft) {
            throw new BusinessRuleViolation('CAMPAIGN_NOT_DRAFT', 'This campaign was already sent; only drafts can be changed, deleted or sent.');
        }

        return $locked;
    }

    private function storeName(): string
    {
        return $this->organizations->summary($this->tenant->requireOrganization())['name'] ?? (string) config('app.name');
    }

    /** r***@example.com — audit entries never hold a full address. */
    private static function mask(string $email): string
    {
        $at = (int) strrpos($email, '@');

        return Str::mask($email, '*', 1, max(0, $at - 1));
    }
}
