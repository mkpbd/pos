<?php

namespace App\Modules\Purchasing\Infrastructure\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * SC5: queued reminder to the supplier about a late purchase order, with the PO attached as PDF
 * (as PurchaseOrderMail: rendered before queueing, travels base64-encoded).
 */
class PurchaseOrderReminderMail extends Notification implements ShouldQueue
{
    use Queueable;

    /**
     * @param  array{number: string, due_date: ?string}  $order  due_date as "d M Y"
     */
    public function __construct(
        public readonly string $organizationName,
        public readonly ?string $replyTo,
        public readonly string $supplierName,
        public readonly array $order,
        public readonly ?string $message,
        public readonly string $filename,
        public readonly string $pdfBase64,
    ) {}

    /**
     * @return list<string>
     */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $number = $this->order['number'];
        $due = $this->order['due_date'];
        $mail = (new MailMessage)
            ->subject($due === null ? "Reminder: purchase order {$number}" : "Reminder: purchase order {$number} was due on {$due}")
            ->greeting("Dear {$this->supplierName},")
            ->line($due === null
                ? "This is a reminder about our purchase order {$number}; we are still waiting for the goods."
                : "This is a reminder that our purchase order {$number} was due on {$due}; we are still waiting for the goods.");
        if ($this->message !== null && trim($this->message) !== '') {
            $mail->line(trim($this->message));
        }
        $mail->line("Please let us know when we can expect delivery. The purchase order is attached; please quote {$number} on your delivery note and invoice.");
        if ($this->replyTo !== null) {
            $mail->replyTo($this->replyTo, $this->organizationName);
        }

        return $mail->salutation("Regards,\n{$this->organizationName}")
            ->attachData((string) base64_decode($this->pdfBase64, true), $this->filename, ['mime' => 'application/pdf']);
    }

    public function pdf(): string
    {
        return (string) base64_decode($this->pdfBase64, true);
    }
}
