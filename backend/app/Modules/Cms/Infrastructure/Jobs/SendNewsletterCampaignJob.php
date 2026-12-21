<?php

namespace App\Modules\Cms\Infrastructure\Jobs;

use App\Modules\Cms\Application\Actions\NewsletterCampaigns;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Throwable;

/**
 * BD2b: mails a campaign that is `sending` to the confirmed subscribers. One attempt: a retry
 * would start without the staff knowing. CM-01: when it fails (an error, or the timeout) the
 * campaign becomes `failed`, and staff can resume it after the last subscriber reached.
 */
class SendNewsletterCampaignJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public int $timeout = 900;

    /** CM-01: a timeout fails the job (and calls failed()) instead of releasing it. */
    public bool $failOnTimeout = true;

    public function __construct(
        public readonly string $campaignId,
        public readonly string $organizationId,
    ) {}

    public function handle(TenantContext $tenant, NewsletterCampaigns $campaigns): void
    {
        $tenant->runAs($this->organizationId, fn () => $campaigns->deliver($this->campaignId));
    }

    /**
     * CM-01: the campaign stops as `failed` instead of staying `sending` for ever.
     */
    public function failed(?Throwable $exception): void
    {
        app(TenantContext::class)->runAs($this->organizationId, fn () => app(NewsletterCampaigns::class)->markFailed(
            $this->campaignId,
            $exception === null ? 'unknown' : class_basename($exception).': '.$exception->getMessage(),
        ));
    }
}
