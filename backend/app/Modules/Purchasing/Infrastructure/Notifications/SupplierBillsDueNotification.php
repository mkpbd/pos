<?php

namespace App\Modules\Purchasing\Infrastructure\Notifications;

use App\Modules\Shared\Application\Localization\LocalizedText;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;

/**
 * SC4a: daily in-app alert — supplier bills overdue or due within `alerts.supplier_bills_days_ahead` days.
 */
class SupplierBillsDueNotification extends Notification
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
        return 'purchasing.supplier_bills_due';
    }
}
