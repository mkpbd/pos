<?php

namespace App\Modules\Hr\Infrastructure\Documents;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Purchasing\Infrastructure\Documents\PurchaseOrderDocument;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Export\PdfRenderer;
use App\Modules\Shared\Infrastructure\Export\DocumentText;
use App\Modules\Shared\Infrastructure\Export\PdfFonts;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\View\Factory as ViewFactory;

/**
 * HR3a: the printed duty roster of a branch (landscape): employees × days with the shift code
 * (or "Off"), holidays and weekly off days marked, the shift legend with times, and a signature
 * line. In the staff user's language, like the payroll documents.
 */
class RosterDocument
{
    public function __construct(
        private readonly PdfRenderer $renderer,
        private readonly ViewFactory $views,
        private readonly DocumentLetterhead $letterhead,
        private readonly BranchDirectory $branches,
    ) {}

    /**
     * @param  array<string, mixed>  $grid  DutyRoster::grid()
     */
    public function render(string $organizationId, array $grid): string
    {
        $from = CarbonImmutable::parse($grid['from']);
        $to = CarbonImmutable::parse($grid['to']);
        $period = DocumentText::date($from).' – '.DocumentText::date($to);
        $html = $this->views->make('hr.duty-roster', [
            'fontCss' => PdfFonts::css(),
            'letterhead' => $this->letterhead->forOrganization($organizationId),
            'branch' => $this->branches->profile($grid['branch_id'], $organizationId)['name'] ?? '',
            'period' => $period,
            'grid' => $grid,
            'shifts' => collect($grid['shifts'])->keyBy('id')->all(),
            'dayLabel' => fn (string $date) => DocumentText::date(CarbonImmutable::parse($date), 'D'),
            'dateLabel' => fn (string $date) => DocumentText::date(CarbonImmutable::parse($date), 'd M'),
        ])->render();

        return $this->renderer->render($html, true, PurchaseOrderDocument::footer(__('documents.roster.title').' · '.$period));
    }

    /**
     * @param  array<string, mixed>  $grid
     */
    public static function filename(array $grid): string
    {
        return "duty-roster-{$grid['from']}-to-{$grid['to']}.pdf";
    }
}
