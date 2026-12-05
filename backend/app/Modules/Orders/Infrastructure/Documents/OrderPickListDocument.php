<?php

namespace App\Modules\Orders\Infrastructure\Documents;

use App\Modules\Orders\Application\Actions\BuildOrderPickList;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Export\PdfRenderer;
use App\Modules\Shared\Infrastructure\Export\DocumentText;
use App\Modules\Shared\Infrastructure\Export\PdfFonts;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\View\Factory as ViewFactory;

/**
 * SC7: the web-order pick list as PDF — the {@see BuildOrderPickList}
 * data on the shared pick-list template: lines in walking order with the per-order quantities,
 * then the orders for packing. Rendered like the transfer challan.
 */
class OrderPickListDocument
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
            .'<span>'.e(__('documents.pick.footer')).'</span><span>'.DocumentText::pages().'</span></div>';

        return $this->renderer->render($this->html($organizationId, $pickList), false, $footer);
    }

    /**
     * @param  array<string, mixed>  $pickList
     */
    public function html(string $organizationId, array $pickList): string
    {
        $letterhead = $this->letterhead->forOrganization($organizationId);
        $timezone = $letterhead['timezone'] !== '' ? $letterhead['timezone'] : (string) config('app.timezone');
        $store = $pickList['store'];

        return $this->views->make('documents.pick-list', [
            'fontCss' => PdfFonts::css(),
            'letterhead' => $letterhead,
            'title' => __('documents.pick.title'),
            'number' => trim(($store['name'] ?? '').(($store['branch_name'] ?? null) ? ' — '.$store['branch_name'] : '')),
            'meta' => [
                trans_choice('documents.pick.orders_count', $pickList['order_count'], ['count' => $pickList['order_count']]),
                __('documents.pick.printed', ['at' => DocumentText::date(CarbonImmutable::parse($pickList['generated_at'])->setTimezone($timezone), 'd M Y H:i')]),
            ],
            'lines' => array_map(fn (array $l) => [
                'location' => $l['location_label'],
                'overflow' => implode(', ', $l['overflow_locations']),
                'name' => $l['product_name'].($l['variant_name'] ? ' — '.$l['variant_name'] : ''),
                'sku' => $l['sku'],
                'barcode' => $l['barcode'],
                'batch' => $l['batch']['batch_number'] ?? null,
                'expires_on' => isset($l['batch']['expires_on']) ? DocumentText::date(CarbonImmutable::parse($l['batch']['expires_on'])) : null,
                'quantity' => $l['quantity'],
                'breakdown' => implode(', ', array_map(fn (array $o) => $o['number'].' × '.$o['quantity'], $l['orders'])),
            ], $pickList['lines']),
            'orders' => $pickList['orders'],
            'note' => null,
        ])->render();
    }

    public static function filename(): string
    {
        return 'pick-list-'.now()->format('Ymd-His').'.pdf';
    }
}
