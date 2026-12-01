<?php

namespace App\Modules\Accounting\Presentation\Http\Controllers;

use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Application\Services\BranchScope;
use App\Modules\Accounting\Presentation\Http\Exports\BooksExport;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Throwable;

/**
 * ACC2 §3: the books for Tally / QuickBooks / a spreadsheet.
 */
class AccountingExportController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly AccountingSettings $settings,
        private readonly BranchScope $scope,
        // A constructor dependency: this is a file download, not one of the `?export=` lists.
        private readonly ListExporter $exports,
    ) {}

    /**
     * Export the books
     *
     * `format=tally|quickbooks|csv`, `date_from`, `date_to` (default: this month), `branch_id`
     * → a file download of the journals in the range by date and number: Tally import XML,
     * QuickBooks Online journal CSV or a generic CSV. Throttled like list exports
     * (exports.rate_limit), at most pos.exports.max_books_rows journal lines (422 EXPORT_TOO_LARGE),
     * audited (`export.created`).
     */
    public function __invoke(Request $request, BooksExport $books, AuditTrail $audit): BinaryFileResponse
    {
        $data = $request->validate([
            'format' => ['required', Rule::in(BooksExport::FORMATS)],
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d', ...($request->filled('date_from') ? ['after_or_equal:date_from'] : [])],
            'branch_id' => ['nullable', 'uuid'],
        ]);
        $org = $this->tenant->requireOrganization();
        $this->settings->get($org);
        /** @var TenantUser $user */
        $user = $request->user();
        $branches = $this->scope->resolve($user, $org, $data['branch_id'] ?? null);
        $today = CarbonImmutable::createFromFormat('!Y-m-d', $this->settings->today($org));
        $from = $data['date_from'] ?? $today->startOfMonth()->toDateString();
        $to = $data['date_to'] ?? $today->toDateString();

        $this->exports->throttle($request);
        // H2b: the books stream one day at a time (bounded memory), so their own, higher limit.
        $limit = (int) config('pos.exports.max_books_rows');
        $total = $books->count($org, $branches, $from, $to);
        if ($total > $limit) {
            throw new BusinessRuleViolation('EXPORT_TOO_LARGE', sprintf('The range has %s journal lines; exports are limited to %s. Narrow the dates and try again.', number_format($total), number_format($limit)), ['limit' => $limit, 'rows' => $total, 'format' => $data['format']]);
        }

        $extension = $data['format'] === 'tally' ? 'xml' : 'csv';
        $directory = storage_path('app/private/exports');
        if (! is_dir($directory)) {
            mkdir($directory, 0700, true);
        }
        $path = $directory.DIRECTORY_SEPARATOR.Str::uuid()->toString().'.'.$extension;
        try {
            $count = $books->write($data['format'], $org, $branches, $from, $to, $path);
        } catch (Throwable $e) {
            @unlink($path);

            throw $e;
        }

        $audit->record('export.created', context: [
            'list' => 'accounting-books', 'format' => $data['format'], 'rows' => $count,
            'filters' => array_filter(['date_from' => $from, 'date_to' => $to, 'branch_id' => $data['branch_id'] ?? null]),
        ]);

        $filename = "books-{$data['format']}-{$from}-{$to}.{$extension}";
        $response = (new BinaryFileResponse($path, 200, [], false))->deleteFileAfterSend();
        $response->headers->set('Content-Type', $extension === 'xml' ? 'application/xml; charset=UTF-8' : 'text/csv; charset=UTF-8');
        $response->headers->set('Content-Disposition', $response->headers->makeDisposition('attachment', $filename));
        $response->headers->set('Cache-Control', 'no-store, private');
        $response->headers->set('X-Export-Rows', (string) $count);

        return $response;
    }
}
