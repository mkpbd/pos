<?php

namespace App\Modules\Storefront\Infrastructure\Notifications;

use App\Modules\Shared\Application\Localization\LocalizedText;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Infrastructure\Models\BuilderReview;
use App\Modules\Storefront\Infrastructure\Models\BuilderSchedule;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Support\Facades\Notification;

/**
 * B11: bell notifications of the builder's publishing workflow (database channel, written in the
 * caller's transaction):
 *
 * - `storefront.builder_review_submitted` → every active user with storefront.publish but the
 *   submitter; link `/storefront/pages?review=<review id>`.
 * - `storefront.builder_review_approved` / `storefront.builder_review_sent_back` → the submitter
 *   (when still active); link `/storefront/builder/<document id>`.
 * - `storefront.builder_schedule_failed` → whoever scheduled it; link `/storefront/builder/<document
 *   id>` (the theme: `/storefront/theme`).
 *
 * Payload: `{title, message, document_id, document_title, review_id?, schedule_id?, url, link}`.
 */
class BuilderPublishingNotifier
{
    public function __construct(
        private readonly UserDirectory $users,
        private readonly TenantContext $tenant,
    ) {}

    public function reviewSubmitted(BuilderReview $review, BuilderDocument $document, ?string $submitterName): void
    {
        $recipients = $this->users->withPermission($this->tenant->requireOrganization(), 'storefront.publish')
            ->reject(fn ($user) => (string) $user->getAuthIdentifier() === $review->submitted_by)->values();
        if ($recipients->isEmpty()) {
            return;
        }
        $link = '/storefront/pages?review='.$review->id;
        Notification::send($recipients, new BuilderPublishingNotification(BuilderPublishingNotification::REVIEW_SUBMITTED, [
            'title' => new LocalizedText('notifications.builder.review_submitted.title', ['page' => $document->title]),
            'message' => new LocalizedText('notifications.builder.review_submitted.'.($review->note === null ? 'message' : 'message_with_note'), [
                'name' => $submitterName ?? new LocalizedText('notifications.fallback.someone'), 'note' => (string) $review->note,
            ]),
            'document_id' => $document->id,
            'document_title' => $document->title,
            'review_id' => $review->id,
            'url' => $link,
            'link' => $link,
        ]));
    }

    public function reviewDecided(BuilderReview $review, BuilderDocument $document, ?BuilderSchedule $schedule = null): void
    {
        if ($review->submitted_by === null) {
            return;
        }
        $recipients = $this->users->active($this->tenant->requireOrganization(), [$review->submitted_by]);
        if ($recipients->isEmpty()) {
            return;
        }
        $approved = $review->status === BuilderReview::APPROVED;
        $link = '/storefront/builder/'.$document->id;
        Notification::send($recipients, new BuilderPublishingNotification(
            $approved ? BuilderPublishingNotification::REVIEW_APPROVED : BuilderPublishingNotification::REVIEW_SENT_BACK,
            [
                'title' => new LocalizedText('notifications.builder.review_'.($approved ? 'approved' : 'sent_back').'.title', ['page' => $document->title]),
                'message' => match (true) {
                    ! $approved => new LocalizedText('notifications.builder.review_sent_back.message', ['comment' => (string) $review->comment]),
                    $schedule !== null => new LocalizedText('notifications.builder.review_approved.message_scheduled', ['at' => $schedule->publish_at->toIso8601String()]),
                    default => new LocalizedText('notifications.builder.review_approved.message'),
                },
                'document_id' => $document->id,
                'document_title' => $document->title,
                'review_id' => $review->id,
                'schedule_id' => $schedule?->id,
                'publish_at' => $schedule?->publish_at->toIso8601String(),
                'url' => $link,
                'link' => $link,
            ],
        ));
    }

    public function scheduleFailed(BuilderSchedule $schedule, BuilderDocument $document): void
    {
        if ($schedule->created_by === null) {
            return;
        }
        $recipients = $this->users->active($this->tenant->requireOrganization(), [$schedule->created_by]);
        if ($recipients->isEmpty()) {
            return;
        }
        $theme = $document->kind === BuilderDocument::KIND_THEME;
        $link = $theme ? '/storefront/theme' : '/storefront/builder/'.$document->id;
        Notification::send($recipients, new BuilderPublishingNotification(BuilderPublishingNotification::SCHEDULE_FAILED, [
            'title' => new LocalizedText('notifications.builder.schedule_failed.title', ['page' => $theme ? new LocalizedText('notifications.fallback.theme') : $document->title]),
            'message' => new LocalizedText('notifications.builder.schedule_failed.message', [
                'reason' => $schedule->failure['message'] ?? new LocalizedText('notifications.builder.schedule_failed.reason'),
            ]),
            'document_id' => $document->id,
            'document_title' => $theme ? 'Theme' : $document->title,
            'schedule_id' => $schedule->id,
            'url' => $link,
            'link' => $link,
        ]));
    }
}
