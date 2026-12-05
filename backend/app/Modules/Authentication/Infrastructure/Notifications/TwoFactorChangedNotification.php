<?php

namespace App\Modules\Authentication\Infrastructure\Notifications;

use App\Modules\Shared\Infrastructure\Notifications\StaffMailMessage;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * G1a: e-mail to a staff user when two-factor sign-in on their account was turned on, turned
 * off, or reset by an administrator — so an unexpected change does not go unnoticed.
 */
class TwoFactorChangedNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public const ENABLED = 'enabled';

    public const DISABLED = 'disabled';

    public const RESET = 'reset';

    /**
     * @param  self::ENABLED|self::DISABLED|self::RESET  $change
     */
    public function __construct(public readonly string $change) {}

    /**
     * @return list<string>
     */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $message = match ($this->change) {
            self::ENABLED => (new StaffMailMessage)
                ->subject(__('notifications.two_factor.enabled_subject'))
                ->line(__('notifications.two_factor.enabled'))
                ->line(__('notifications.two_factor.recovery_codes')),
            self::DISABLED => (new StaffMailMessage)
                ->subject(__('notifications.two_factor.disabled_subject'))
                ->line(__('notifications.two_factor.disabled')),
            default => (new StaffMailMessage)
                ->subject(__('notifications.two_factor.reset_subject'))
                ->line(__('notifications.two_factor.reset'))
                ->line(__('notifications.two_factor.set_up_again')),
        };

        return $message
            ->line(__('notifications.two_factor.not_you'))
            ->action(__('notifications.two_factor.action'), rtrim((string) config('pos.frontend_url'), '/').'/admin/profile');
    }
}
