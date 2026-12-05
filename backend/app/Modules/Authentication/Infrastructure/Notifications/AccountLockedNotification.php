<?php

namespace App\Modules\Authentication\Infrastructure\Notifications;

use App\Modules\Shared\Infrastructure\Notifications\StaffMailMessage;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * G1a: e-mail to a staff user whose account was locked after many failed sign-ins.
 */
class AccountLockedNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public function __construct(public readonly int $minutes) {}

    /**
     * @return list<string>
     */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        return (new StaffMailMessage)
            ->subject(__('notifications.account_locked.subject'))
            ->line(__('notifications.account_locked.locked', ['minutes' => $this->minutes]))
            ->line(__('notifications.account_locked.not_you'))
            ->action(__('notifications.account_locked.action'), rtrim((string) config('pos.frontend_url'), '/').'/admin/forgot-password');
    }
}
