<?php

namespace App\Modules\Inventory\Infrastructure\Documents;

use App\Modules\Inventory\Application\Queries\PutAwayList;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Export\PdfRenderer;
use App\Modules\Shared\Infrastructure\Export\DocumentText;
use App\Modules\Shared\Infrastructure\Export\ExportValues;
use App\Modules\Shared\Infrastructure\Export\PdfFonts;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\View\Factory as ViewFactory;

/**
 * SC7: the put-away list of a goods receipt or a received transfer — letterhead, the receiving
 * store, the source document and the lines of {@see PutAwayList}
 * in walking order (location, overflow locations, item, batch / expiry, quantity, a tick box).
 * Rendered like the transfer challan.
 */
class PutAwayDocument
{
    public function __construct(
        private readonly PdfRenderer $renderer,
        private readonly ViewFactory $views,
        private readonly DocumentLetterhead $letterhead,
    ) {}

    /**
     * PDF bytes; throws PdfUnavailable (503) when no renderer can run.
     *
     * @param  array{number: string, store: string, source_label: string, source: string, date: \DateTimeInterface}  $header
     * @param  list<array<string, mixed>>  $lines  PutAwayList lines
     */
    public function render(string $organizationId, array $header, array $lines): string
    {
        return $this->renderer->render($this->html($organizationId, $header, $lines), false, self::footer($header['number']));
    }

    /**
     * @param  array{number: string, store: string, source_label: string, source: string, date: \DateTimeInterface}  $header
     * @param  list<array<string, mixed>>  $lines
     */
    public function html(string $organizationId, array $header, array $lines): string
    {
        $letterhead = $this->letterhead->forOrganization($organizationId);
        $timezone = $letterhead['timezone'] !== '' ? $letterhead['timezone'] : (string) config('app.timezone');

        return $this->views->make('inventory.put-away', [
            'fontCss' => PdfFonts::css(),
            'letterhead' => $letterhead,
            'number' => $header['number'],
            'meta' => [DocumentText::date(CarbonImmutable::instance($header['date'])->setTimezone($timezone)), trans_choice('documents.put_away.lines', count($lines), ['count' => count($lines)])],
            'store' => $header['store'],
            'sourceLabel' => match ($header['source_label']) {
                'Supplier' => __('documents.supplier'),
                'Transfer from' => __('documents.transfer_from'),
                default => $header['source_label'],
            },
            'source' => $header['source'],
            'lines' => array_map(fn (array $line) => [
                'location' => $line['location']['code'] ?? null,
                'overflow' => implode(', ', $line['overflow']),
                'sku' => $line['variant']['sku'] ?? '',
                'name' => $line['variant'] === null ? '' : $line['variant']['product_name'].($line['variant']['variant_name'] ? ' — '.$line['variant']['variant_name'] : ''),
                'unit' => $line['variant']['unit_code'] ?? '',
                'batch' => $line['batch']['batch_number'] ?? null,
                'expires_on' => isset($line['batch']['expires_on']) ? DocumentText::date(CarbonImmutable::parse($line['batch']['expires_on'])) : null,
                'quantity' => ExportValues::quantity($line['quantity']),
            ], $lines),
        ])->render();
    }

    public static function filename(string $number): string
    {
        return $number.'-put-away.pdf';
    }

    private static function footer(string $number): string
    {
        return '<div style="width:100%;font-size:8px;color:#555;padding:0 10mm;font-family:sans-serif;display:flex;justify-content:space-between">'
            .'<span>'.e(__('documents.put_away.footer', ['number' => $number])).'</span><span>'.DocumentText::pages().'</span></div>';
    }
}
