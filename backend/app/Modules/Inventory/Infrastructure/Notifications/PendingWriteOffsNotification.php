<?php

namespace App\Modules\Inventory\Infrastructure\Notifications;

use App\Modules\Shared\Application\Localization\LocalizedText;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;

/**
 * SC6: daily in-app alert — write-offs waiting for approval for more than a day.
 */
class PendingWriteOffsNotification extends Notification
{
    use Queueable;

    /**
     * @param  array<string, mixed>  $payload
     */
    public function __construct(public readonly array $payload) {}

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
        return 'inventory.write_offs_pending';
    }
}
