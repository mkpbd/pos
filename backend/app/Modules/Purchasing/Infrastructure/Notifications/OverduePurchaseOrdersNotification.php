<?php

namespace App\Modules\Purchasing\Infrastructure\Notifications;

use App\Modules\Shared\Application\Localization\LocalizedText;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;

/**
 * SC5: daily in-app alert — purchase orders at least a day late and follow-ups due.
 */
class OverduePurchaseOrdersNotification extends Notification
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
        return 'purchasing.purchase_orders_overdue';
    }
}
