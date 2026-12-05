<?php

namespace App\Modules\Purchasing\Infrastructure\Documents;

use App\Modules\Inventory\Application\Contracts\BatchDirectory;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseReturn;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseReturnLine;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Export\PdfRenderer;
use App\Modules\Shared\Infrastructure\Export\DocumentText;
use App\Modules\Shared\Infrastructure\Export\ExportValues;
use App\Modules\Shared\Infrastructure\Export\PdfFonts;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\View\Factory as ViewFactory;
use Illuminate\Support\Str;

/**
 * The debit note of a purchase return (SC4b): letterhead (with the organization's BIN), the
 * return number and date, the supplier with its BIN, the linked goods receipt and supplier
 * invoice number (receipt-based returns), the reason, the lines (batch, serials, quantity,
 * unit cost, value, VAT) and the totals the supplier's account is debited with. Rendered like
 * the goods receipt document.
 */
class PurchaseReturnDocument
{
    public function __construct(
        private readonly PdfRenderer $renderer,
        private readonly ViewFactory $views,
        private readonly DocumentLetterhead $letterhead,
        private readonly ProductDirectory $products,
        private readonly BatchDirectory $batches,
        private readonly SupplierDirectory $suppliers,
    ) {}

    /** PDF bytes; throws PdfUnavailable (503) when no renderer can run. */
    public function render(PurchaseReturn $return, ?string $locale = null): string
    {
        // BN4: in the staff user's language, or $locale (supplier e-mails attach the English document).
        return DocumentText::in($locale, fn () => $this->renderer->render($this->html($return), false, PurchaseOrderDocument::footer($return->number)));
    }

    public function html(PurchaseReturn $return): string
    {
        $organizationId = $return->organization_id;
        $lines = $return->lines()->get();
        $variants = $this->products->variants($organizationId, $lines->pluck('variant_id')->all());
        $batches = $this->batches->summaries($organizationId, $lines->pluck('batch_id')->filter()->values()->all());
        $receipt = $return->goods_receipt_id === null ? null
            : GoodsReceipt::query()->whereKey($return->goods_receipt_id)->first(['id', 'number', 'supplier_invoice_number']);
        $money = fn (string $value) => ExportValues::grouped($value, 2);
        $letterhead = $this->letterhead->forOrganization($organizationId);
        $timezone = $letterhead['timezone'] !== '' ? $letterhead['timezone'] : (string) config('app.timezone');

        return $this->views->make('purchasing.debit-note', [
            'fontCss' => PdfFonts::css(),
            'letterhead' => $letterhead,
            'supplier' => $this->suppliers->contacts($organizationId, [$return->supplier_id])[$return->supplier_id] ?? null,
            'return' => [
                'number' => $return->number,
                'date' => DocumentText::date(CarbonImmutable::instance($return->created_at)->setTimezone($timezone)),
                'receipt_number' => $receipt?->number,
                'invoice_number' => $receipt?->supplier_invoice_number,
                'reason' => $return->reason,
                'notes' => $return->notes,
                'currency' => $return->currency,
                'subtotal' => $money($return->subtotal),
                'tax_total' => $money($return->tax_total),
                'total' => $money($return->total),
            ],
            'lines' => $lines->map(function (PurchaseReturnLine $line) use ($variants, $batches, $money) {
                $variant = $variants[$line->variant_id] ?? null;

                return [
                    'sku' => $variant['sku'] ?? '',
                    'name' => $variant === null ? '' : $variant['product_name'].($variant['variant_name'] ? ' — '.$variant['variant_name'] : ''),
                    'unit' => $variant['unit_code'] ?? '',
                    'batch' => $line->batch_id === null ? null : ($batches[$line->batch_id]['batch_number'] ?? null),
                    'serials' => $line->serials ?? [],
                    'quantity' => ExportValues::quantity($line->quantity),
                    'unit_cost' => PurchaseOrderDocument::cost($line->unit_cost),
                    'value' => $money($line->line_subtotal),
                    'tax_rate' => PurchaseOrderDocument::percent($line->tax_rate),
                    'tax' => $money($line->line_tax),
                    'total' => $money($line->line_total),
                ];
            })->values()->all(),
        ])->render();
    }

    /**
     * @param  array{code: string}  $supplier
     */
    public static function filename(PurchaseReturn $return, array $supplier): string
    {
        return 'debit-note-'.$return->number.'-'.Str::slug($supplier['code']).'.pdf';
    }
}
