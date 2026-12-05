<?php

namespace App\Modules\Purchasing\Infrastructure\Documents;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Inventory\Application\Contracts\BatchDirectory;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceiptLine;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrder;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Export\PdfRenderer;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Export\DocumentText;
use App\Modules\Shared\Infrastructure\Export\ExportValues;
use App\Modules\Shared\Infrastructure\Export\PdfFonts;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Illuminate\Contracts\View\Factory as ViewFactory;
use Illuminate\Support\Str;

/**
 * SC5: the rejection note of a goods receipt — the goods refused at the quality check and handed
 * back to the supplier's driver: letterhead, the supplier with its BIN, the receipt, its order and
 * the supplier's invoice number, the rejected lines (batch, delivered, accepted and rejected
 * quantities, reason and note) and signatures of the driver and the store. Rendered like the
 * debit note. A receipt without rejected lines has none (422 NO_REJECTIONS).
 */
class RejectionNoteDocument
{
    public function __construct(
        private readonly PdfRenderer $renderer,
        private readonly ViewFactory $views,
        private readonly DocumentLetterhead $letterhead,
        private readonly ProductDirectory $products,
        private readonly BatchDirectory $batches,
        private readonly SupplierDirectory $suppliers,
        private readonly BranchDirectory $branches,
    ) {}

    /** PDF bytes; throws PdfUnavailable (503) when no renderer can run. */
    public function render(GoodsReceipt $receipt): string
    {
        $html = $this->html($receipt);

        return $this->renderer->render($html, false, PurchaseOrderDocument::footer($receipt->number));
    }

    public function html(GoodsReceipt $receipt): string
    {
        $organizationId = $receipt->organization_id;
        $lines = $receipt->lines()->where('rejected_quantity', '>', 0)->orderBy('id')->get();
        if ($lines->isEmpty()) {
            throw new BusinessRuleViolation('NO_REJECTIONS', "Nothing was rejected on goods receipt {$receipt->number}.");
        }
        $variants = $this->products->variants($organizationId, $lines->pluck('variant_id')->all());
        $batches = $this->batches->summaries($organizationId, $lines->pluck('batch_id')->filter()->values()->all());
        $store = $this->branches->storeSummaries($organizationId, [$receipt->store_id])[$receipt->store_id] ?? null;

        return $this->views->make('purchasing.rejection-note', [
            'fontCss' => PdfFonts::css(),
            'letterhead' => $this->letterhead->forOrganization($organizationId),
            'supplier' => $this->suppliers->contacts($organizationId, [$receipt->supplier_id])[$receipt->supplier_id] ?? null,
            'store' => $store === null ? '' : $store['name'].' — '.$store['branch_name'],
            'receipt' => [
                'number' => $receipt->number,
                'date' => DocumentText::date($receipt->invoice_date),
                'order_number' => $receipt->purchase_order_id === null ? null : PurchaseOrder::query()->whereKey($receipt->purchase_order_id)->value('number'),
                'invoice_number' => $receipt->supplier_invoice_number,
            ],
            'lines' => $lines->map(function (GoodsReceiptLine $line) use ($variants, $batches) {
                $variant = $variants[$line->variant_id] ?? null;

                return [
                    'sku' => $variant['sku'] ?? '',
                    'name' => $variant === null ? '' : $variant['product_name'].($variant['variant_name'] ? ' — '.$variant['variant_name'] : ''),
                    'unit' => $variant['unit_code'] ?? '',
                    'batch' => $line->batch_id === null ? null : ($batches[$line->batch_id]['batch_number'] ?? null),
                    'delivered' => ExportValues::quantity($line->quantity),
                    'accepted' => ExportValues::quantity($line->accepted_quantity),
                    'rejected' => ExportValues::quantity($line->rejected_quantity),
                    'reason' => $line->rejection_reason === null ? '' : DocumentText::word('rejection_reason', $line->rejection_reason, $line->rejection_reason->label()),
                    'note' => $line->rejection_note,
                ];
            })->values()->all(),
        ])->render();
    }

    /**
     * @param  array{code: string}  $supplier
     */
    public static function filename(GoodsReceipt $receipt, array $supplier): string
    {
        return 'rejection-note-'.$receipt->number.'-'.Str::slug($supplier['code']).'.pdf';
    }
}
