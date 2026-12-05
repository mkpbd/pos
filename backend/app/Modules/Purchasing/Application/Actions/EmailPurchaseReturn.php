<?php

namespace App\Modules\Purchasing\Application\Actions;

use App\Modules\Purchasing\Infrastructure\Documents\PurchaseReturnDocument;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseReturn;
use App\Modules\Purchasing\Infrastructure\Notifications\PurchaseReturnMail;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Infrastructure\Export\ExportValues;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Validation\ValidationException;

/**
 * E-mails a purchase return's debit note to the supplier (SC4b), to the given address or the
 * supplier's own, with an optional message. As EmailPurchaseOrder: the PDF is rendered inside
 * the transaction, so a PDF failure (503 PDF_UNAVAILABLE) sends nothing; the e-mail is queued
 * after the commit. Records emailed_at / emailed_to and audits the address.
 */
class EmailPurchaseReturn
{
    public function __construct(
        private readonly PurchaseReturnDocument $document,
        private readonly SupplierDirectory $suppliers,
        private readonly DocumentLetterhead $letterhead,
        private readonly AuditTrail $audit,
    ) {}

    public function send(PurchaseReturn $return, ?string $to, ?string $message = null): PurchaseReturn
    {
        return DB::transaction(function () use ($return, $to, $message) {
            $locked = PurchaseReturn::query()->whereKey($return->id)->lockForUpdate()->firstOrFail();
            $contact = $this->suppliers->contacts($locked->organization_id, [$locked->supplier_id])[$locked->supplier_id];
            $address = filled($to) ? (string) $to : $contact['email'];
            if ($address === null || filter_var($address, FILTER_VALIDATE_EMAIL) === false) {
                throw ValidationException::withMessages(['to' => [filled($to) ? 'Enter a valid e-mail address.' : __(':contact has no e-mail address; enter one.', ['contact' => $contact['name']])]]);
            }
            $letterhead = $this->letterhead->forOrganization($locked->organization_id);
            $receipt = $locked->goods_receipt_id === null ? null
                : GoodsReceipt::query()->whereKey($locked->goods_receipt_id)->first(['id', 'number', 'supplier_invoice_number']);

            $mail = new PurchaseReturnMail(
                organizationName: $letterhead['name'],
                replyTo: filled($letterhead['email'] ?? null) ? (string) $letterhead['email'] : null,
                supplierName: $contact['contact_person'] ?: $contact['name'],
                return: [
                    'number' => $locked->number,
                    'total' => ExportValues::grouped($locked->total, 2),
                    'currency' => $locked->currency,
                    'receipt_number' => $receipt?->number,
                    'invoice_number' => filled($receipt?->supplier_invoice_number) ? (string) $receipt->supplier_invoice_number : null,
                ],
                message: filled($message) ? trim((string) $message) : null,
                filename: PurchaseReturnDocument::filename($locked, $contact),
                // BN4: the supplier's copy stays English (suppliers have no language of their own).
                pdfBase64: base64_encode($this->document->render($locked, 'en')),
            );
            $previous = $locked->emailed_to;
            $locked->forceFill(['emailed_at' => now(), 'emailed_to' => $address])->save();
            $this->audit->record('purchase_return.emailed', $locked, ['emailed_to' => $previous], ['emailed_to' => $address]);

            DB::afterCommit(fn () => Notification::route('mail', $address)->notify($mail));

            return $locked;
        });
    }
}
