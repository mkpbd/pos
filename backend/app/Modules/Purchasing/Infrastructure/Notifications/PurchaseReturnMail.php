<?php

namespace App\Modules\Purchasing\Infrastructure\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Queued e-mail with a purchase return's debit note attached as PDF (SC4b), sent on demand to
 * the supplier. As PurchaseOrderMail: the PDF is rendered before queueing and travels
 * base64-encoded in the queued job; an optional message from the sender goes in the body.
 */
class PurchaseReturnMail extends Notification implements ShouldQueue
{
    use Queueable;

    /**
     * @param  array{number: string, total: string, currency: string, receipt_number: ?string, invoice_number: ?string}  $return
     */
    public function __construct(
        public readonly string $organizationName,
        public readonly ?string $replyTo,
        public readonly string $supplierName,
        public readonly array $return,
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
        $against = match (true) {
            $this->return['invoice_number'] !== null => " against your invoice {$this->return['invoice_number']}",
            $this->return['receipt_number'] !== null => " against our goods receipt {$this->return['receipt_number']}",
            default => '',
        };
        $mail = (new MailMessage)
            ->subject("Debit note {$this->return['number']} — {$this->organizationName}")
            ->greeting("Dear {$this->supplierName},")
            ->line("Please find attached our debit note {$this->return['number']} for {$this->return['currency']} {$this->return['total']} for goods returned to you{$against}.");
        if ($this->message !== null) {
            $mail->line($this->message);
        }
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
