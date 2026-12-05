<?php

namespace App\Modules\Hr\Infrastructure\Notifications;

use App\Modules\Shared\Application\Localization\LocalizedText;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;

/**
 * In-app HR notifications: `hr.leave_requested` (to the approvers of the employee's branch),
 * `hr.leave_approved` / `hr.leave_rejected` (to the employee's user). Payload: title, message,
 * link (+ ids).
 */
class HrNotification extends Notification
{
    use Queueable;

    /**
     * @param  array<string, mixed>  $payload
     */
    public function __construct(public readonly string $type, public readonly array $payload) {}

    /**
     * @return list<string>
     */
    public function via(object $notifiable): array
    {
        return ['database'];
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        return LocalizedText::resolveIn($this->payload);
    }

    public function databaseType(object $notifiable): string
    {
        return $this->type;
    }
}
