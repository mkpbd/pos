<?php

namespace App\Modules\Inventory\Infrastructure\Documents;

use App\Modules\Inventory\Application\Queries\TransferPickList;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Export\PdfRenderer;
use App\Modules\Shared\Infrastructure\Export\DocumentText;
use App\Modules\Shared\Infrastructure\Export\ExportValues;
use App\Modules\Shared\Infrastructure\Export\PdfFonts;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\View\Factory as ViewFactory;

/**
 * SC7: the pick list of a stock transfer as PDF — the {@see TransferPickList}
 * data on the shared pick-list template (source store locations, batches, quantities). No prices.
 */
class TransferPickListDocument
{
    public function __construct(
        private readonly PdfRenderer $renderer,
        private readonly ViewFactory $views,
        private readonly DocumentLetterhead $letterhead,
    ) {}

    /**
     * PDF bytes; throws PdfUnavailable (503) when no renderer can run.
     *
     * @param  array<string, mixed>  $pickList
     */
    public function render(string $organizationId, array $pickList): string
    {
        $footer = '<div style="width:100%;font-size:8px;color:#555;padding:0 10mm;font-family:sans-serif;display:flex;justify-content:space-between">'
            .'<span>'.e($pickList['transfer']['number']).'</span><span>'.DocumentText::pages().'</span></div>';

        return $this->renderer->render($this->html($organizationId, $pickList), false, $footer);
    }

    /**
     * @param  array<string, mixed>  $pickList
     */
    public function html(string $organizationId, array $pickList): string
    {
        $store = fn (?array $s) => $s === null ? '' : $s['name'].' — '.$s['branch_name'];

        return $this->views->make('documents.pick-list', [
            'fontCss' => PdfFonts::css(),
            'letterhead' => $this->letterhead->forOrganization($organizationId),
            'title' => __('documents.pick.transfer_title'),
            'number' => $pickList['transfer']['number'],
            'meta' => [
                __('documents.status_line', ['status' => DocumentText::word('transfer_status', $pickList['transfer']['status'], (string) ExportValues::status($pickList['transfer']['status']))]),
                __('documents.from_line', ['name' => $store($pickList['from_store'])]),
                __('documents.to_line', ['name' => $store($pickList['to_store'])]),
            ],
            'lines' => array_map(fn (array $l) => [
                'location' => $l['location_label'],
                'overflow' => implode(', ', $l['overflow_locations']),
                'name' => $l['product_name'].($l['variant_name'] ? ' — '.$l['variant_name'] : ''),
                'sku' => $l['sku'],
                'barcode' => $l['barcode'],
                'batch' => $l['batch']['batch_number'] ?? null,
                'expires_on' => isset($l['batch']['expires_on']) ? DocumentText::date(CarbonImmutable::parse($l['batch']['expires_on'])) : null,
                'quantity' => trim(ExportValues::quantity($l['quantity']).' '.($l['unit'] ?? '')),
            ], $pickList['lines']),
            'orders' => null,
            'note' => $pickList['transfer']['note'],
        ])->render();
    }

    /**
     * @param  array<string, mixed>  $pickList
     */
    public static function filename(array $pickList): string
    {
        return $pickList['transfer']['number'].'-pick-list.pdf';
    }
}
