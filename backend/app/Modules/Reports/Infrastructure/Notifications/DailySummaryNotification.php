<?php

namespace App\Modules\Reports\Infrastructure\Notifications;

use App\Modules\Shared\Application\Localization\LocalizedText;
use App\Modules\Shared\Infrastructure\Notifications\StaffMailMessage;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * R1: the owners' daily summary — in the inbox at once (sync) and as a queued e-mail with the
 * same figures (the recipient's branch scope).
 */
class DailySummaryNotification extends Notification implements ShouldQueue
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
        return ['database', 'mail'];
    }

    /**
     * @return array<string, string>
     */
    public function viaConnections(): array
    {
        return ['database' => 'sync'];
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
        return 'reports.daily_summary';
    }

    public function toMail(object $notifiable): MailMessage
    {
        $p = LocalizedText::resolveIn($this->payload);
        $money = fn (string $amount) => $amount.' '.$p['currency'];
        $mail = (new StaffMailMessage)
            ->subject($p['title'])
            ->line(__('notifications.daily_summary.mail.sales', ['amount' => $money($p['sales_total']), 'count' => $p['sales_count']]))
            ->line(__('notifications.daily_summary.mail.web_orders', ['count' => $p['web_orders']]))
            ->line(__('notifications.daily_summary.mail.cash', ['amount' => $money($p['cash_collected'])]))
            ->line(__('notifications.daily_summary.mail.refunds', ['amount' => $money($p['refunds'])]))
            ->line(__('notifications.daily_summary.mail.low_stock', ['count' => $p['low_stock_count']]));
        if ($p['top_products'] !== []) {
            $mail->line(__('notifications.daily_summary.mail.top_products', [
                'list' => implode(', ', array_map(fn (array $t) => $t['name'].' ('.$money($t['net_sales']).')', $p['top_products'])),
            ]));
        }
        // SC4a: supplier bills overdue / due soon (recipients who pay suppliers).
        if (is_array($p['supplier_bills'] ?? null)) {
            $b = $p['supplier_bills'];
            $mail->line(__('notifications.daily_summary.mail.supplier_bills', [
                'overdue' => $b['overdue_count'], 'overdue_amount' => $money($b['overdue_amount']),
                'due_soon' => $b['due_soon_count'], 'due_soon_amount' => $money($b['due_soon_amount']),
            ]));
        }
        // SC5: late purchase orders and follow-ups due (recipients who manage purchases).
        if (is_array($p['overdue_purchase_orders'] ?? null)) {
            $o = $p['overdue_purchase_orders'];
            $mail->line(__('notifications.daily_summary.mail.overdue_purchase_orders', ['count' => $o['overdue_count'], 'follow_ups' => $o['follow_ups_due_count']]));
        }

        return $mail->action(__('notifications.daily_summary.mail.action'), rtrim((string) config('pos.frontend_url'), '/').'/admin'.$p['link']);
    }
}
