<?php

namespace App\Modules\Hr\Infrastructure\Documents;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Domain\AmountInWords;
use App\Modules\Hr\Infrastructure\Models\PayrollLine;
use App\Modules\Hr\Infrastructure\Models\PayrollRun;
use App\Modules\Purchasing\Infrastructure\Documents\PurchaseOrderDocument;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Export\PdfRenderer;
use App\Modules\Shared\Domain\BanglaAmountInWords;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Export\DocumentText;
use App\Modules\Shared\Infrastructure\Export\ExportValues;
use App\Modules\Shared\Infrastructure\Export\PdfFonts;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\View\Factory as ViewFactory;

/**
 * HR2 §6b: the payslip of a payroll line (letterhead, branch, period, the employee with the
 * masked account, earnings, deductions, the net in figures and in words, attendance) and
 * the salary sheet of a run (landscape, every line and the totals). Rendered like the purchasing
 * documents; BN4: in the staff user's language (Bangla amount in words in Bangla).
 */
class PayrollDocuments
{
    public function __construct(
        private readonly PdfRenderer $renderer,
        private readonly ViewFactory $views,
        private readonly DocumentLetterhead $letterhead,
        private readonly BranchDirectory $branches,
    ) {}

    /** PDF bytes; throws PdfUnavailable (503) when no renderer can run. */
    public function payslip(PayrollRun $run, PayrollLine $line): string
    {
        $html = $this->views->make('hr.payslip', $this->common($run) + [
            'line' => $line,
            'money' => fn (mixed $v) => ExportValues::grouped((string) $v, 2),
            // BN4: the amount in words in the document's language.
            'words' => DocumentText::locale() === 'bn' ? BanglaAmountInWords::taka((string) $line->net_pay) : AmountInWords::taka((string) $line->net_pay),
        ])->render();

        return $this->renderer->render($html, false, PurchaseOrderDocument::footer($run->number.' · '.$line->employee_code));
    }

    public function salarySheet(PayrollRun $run): string
    {
        $lines = $run->lines()->orderBy('employee_name')->orderBy('employee_code')->get();
        $totals = [];
        foreach (PayrollLine::MONEY as $key) {
            $totals[$key] = '0.00';
        }
        foreach ($lines as $line) {
            foreach (PayrollLine::MONEY as $key) {
                $totals[$key] = Decimal::add($totals[$key], (string) $line->{$key}, 2);
            }
        }
        $html = $this->views->make('hr.salary-sheet', $this->common($run) + [
            'lines' => $lines,
            'totals' => $totals,
            'money' => fn (mixed $v) => ExportValues::grouped((string) $v, 2),
        ])->render();

        return $this->renderer->render($html, true, PurchaseOrderDocument::footer($run->number));
    }

    public static function filename(PayrollRun $run, ?PayrollLine $line = null): string
    {
        return $line === null ? "salary-sheet-{$run->number}-{$run->period}.pdf" : "payslip-{$run->period}-{$line->employee_code}.pdf";
    }

    /**
     * @return array<string, mixed>
     */
    private function common(PayrollRun $run): array
    {
        return [
            'fontCss' => PdfFonts::css(),
            'letterhead' => $this->letterhead->forOrganization($run->organization_id),
            'branch' => $this->branches->profile($run->branch_id, $run->organization_id)['name'] ?? '',
            'run' => $run,
            'month' => DocumentText::date(CarbonImmutable::createFromFormat('!Y-m', $run->period), 'F Y'),
            'title' => $run->kind === 'bonus' ? __('documents.payslip.festival_bonus_of', ['name' => $run->festival_name]) : __('documents.payslip.salary'),
            'nonZero' => fn (mixed $v) => ! Decimal::isZero((string) $v),
        ];
    }
}
