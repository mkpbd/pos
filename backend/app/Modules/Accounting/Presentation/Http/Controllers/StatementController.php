<?php

namespace App\Modules\Accounting\Presentation\Http\Controllers;

use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Application\Services\BranchScope;
use App\Modules\Accounting\Application\Statements\BookListings;
use App\Modules\Accounting\Application\Statements\FinancialStatements;
use App\Modules\Accounting\Presentation\Http\Exports\BookExport;
use App\Modules\Accounting\Presentation\Http\Exports\StatementExport;
use App\Modules\Accounting\Presentation\Http\Exports\TrialBalanceExport;
use App\Modules\Media\Application\Contracts\MediaLibrary;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Storefront\Application\Queries\StorefrontConfig;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;

/**
 * ACC3b: Accounting → Financial reports — the statement of financial position and the profit
 * and loss statement, with an optional comparison column, statement checks and the letterhead.
 * ACC3c: cash flow, trial balance, general ledger and day book.
 */
class StatementController
{
    /** Titles of the exported files (date range appended). */
    private const TITLES = [
        FinancialStatements::PROFIT_AND_LOSS => 'Profit and loss',
        FinancialStatements::CASH_FLOW => 'Statement of cash flows',
        FinancialStatements::TRIAL_BALANCE => 'Trial balance',
        BookListings::GENERAL_LEDGER => 'General ledger',
        BookListings::DAY_BOOK => 'Day book',
    ];

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly AccountingSettings $settings,
        private readonly BranchScope $scope,
        private readonly FinancialStatements $statements,
    ) {}

    /**
     * Financial statement
     *
     * `financial_position`: `as_of` (default today), `compare=none|previous_year|custom`
     * (`compare_as_of`). `profit_and_loss`, `cash_flow` (ACC3c): `date_from` (default the fiscal
     * year's first day), `date_to` (default today), `compare=none|previous_year|previous_period|custom`
     * (`compare_from`, `compare_to`). `trial_balance` (ACC3c): `date_from` (default the fiscal
     * year's first day), `date_to`. `general_ledger` (ACC3c): `date_from` (default the month's
     * first day), `date_to`, `account_id` (with its sub-accounts). `day_book` (ACC3c): `date_from`,
     * `date_to` (default today). All: `branch_id`. Returns the period(s), the statement's `rows`
     * (general ledger: `accounts`; day book: `journals`; both with `total_debit` / `total_credit`),
     * `checks` and `organization` (letterhead). `?export=xlsx|csv|pdf`, with `level=summary|standard|detailed`
     * and `hide_zero` for the statements with rows. A general ledger or day book of more than
     * 5,000 lines (50,000 exported) is refused: 422 STATEMENT_TOO_LARGE.
     */
    public function show(Request $request, string $statement, ListExporter $exports, StatementExport $export, TrialBalanceExport $trialExport, BookExport $bookExport, BookListings $books, OrganizationDirectory $organizations, StorefrontConfig $storefront, MediaLibrary $media): Response
    {
        $org = $this->tenant->requireOrganization();
        $position = $statement === FinancialStatements::FINANCIAL_POSITION;
        $comparing = in_array($statement, [FinancialStatements::PROFIT_AND_LOSS, FinancialStatements::CASH_FLOW], true);
        $data = $request->validate([
            'branch_id' => ['nullable', 'uuid'],
            'level' => ['nullable', Rule::in(['summary', 'standard', 'detailed'])],
            'hide_zero' => ['nullable', 'boolean'],
            ...($position ? [
                'compare' => ['nullable', Rule::in(['none', 'previous_year', 'custom'])],
                'as_of' => ['nullable', 'date_format:Y-m-d'],
                'compare_as_of' => ['required_if:compare,custom', 'nullable', 'date_format:Y-m-d'],
            ] : [
                'date_from' => ['nullable', 'date_format:Y-m-d'],
                'date_to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:date_from'],
            ]),
            ...($comparing ? [
                'compare' => ['nullable', Rule::in(['none', 'previous_year', 'previous_period', 'custom'])],
                'compare_from' => ['required_if:compare,custom', 'nullable', 'date_format:Y-m-d'],
                'compare_to' => ['required_if:compare,custom', 'nullable', 'date_format:Y-m-d', 'after_or_equal:compare_from'],
            ] : []),
            ...($statement === BookListings::GENERAL_LEDGER ? [
                'account_id' => ['nullable', 'uuid', Rule::exists('accounts', 'id')->where('organization_id', $org)],
            ] : []),
        ]);
        $this->settings->get($org);
        /** @var TenantUser $user */
        $user = $request->user();
        $branchIds = $this->scope->resolve($user, $org, $data['branch_id'] ?? null);
        $today = $this->settings->today($org);
        $compare = $data['compare'] ?? 'none';
        $day = fn (string $d) => CarbonImmutable::createFromFormat('!Y-m-d', $d);
        $format = ListExporter::requested($request);
        $comparePeriod = null;

        if ($position) {
            $asOf = $data['as_of'] ?? $today;
            $compareAsOf = match ($compare) {
                'previous_year' => $day($asOf)->subYearNoOverflow()->toDateString(),
                'custom' => $data['compare_as_of'],
                default => null,
            };
            $result = $this->statements->financialPosition($org, $branchIds, $asOf, $compareAsOf);
            $period = ['as_of' => $asOf];
            $comparePeriod = $compareAsOf === null ? null : ['as_of' => $compareAsOf];
            $title = 'Statement of financial position — as at '.$asOf;
        } else {
            $to = $data['date_to'] ?? $today;
            $from = $data['date_from'] ?? match ($statement) {
                BookListings::DAY_BOOK => $to,
                BookListings::GENERAL_LEDGER => $day($to)->startOfMonth()->toDateString(),
                default => $this->settings->fiscalYearStart($org, $to),
            };
            if ($from > $to) {
                $from = $to;
            }
            $days = (int) $day($from)->diffInDays($day($to));
            $range = ! $comparing ? null : match ($compare) {
                'previous_year' => [$day($from)->subYearNoOverflow()->toDateString(), $day($to)->subYearNoOverflow()->toDateString()],
                'previous_period' => [$day($from)->subDays($days + 1)->toDateString(), $day($from)->subDay()->toDateString()],
                'custom' => [$data['compare_from'], $data['compare_to']],
                default => null,
            };
            $limit = $format ? BookListings::EXPORT_LIMIT : BookListings::SCREEN_LIMIT;
            $withChecks = fn (array $listing) => $listing + ['checks' => $this->statements->postingChecks($org), 'fiscal_year_start' => $this->settings->fiscalYearStart($org, $from)];
            $result = match ($statement) {
                FinancialStatements::PROFIT_AND_LOSS => $this->statements->profitAndLoss($org, $branchIds, $from, $to, $range),
                FinancialStatements::CASH_FLOW => $this->statements->cashFlow($org, $branchIds, $from, $to, $range),
                FinancialStatements::TRIAL_BALANCE => $this->statements->trialBalance($org, $branchIds, $from, $to),
                BookListings::GENERAL_LEDGER => $withChecks($books->generalLedger($org, $branchIds, $from, $to, $data['account_id'] ?? null, $limit)),
                BookListings::DAY_BOOK => $withChecks($books->dayBook($org, $branchIds, $from, $to, $limit)),
            };
            $period = ['date_from' => $from, 'date_to' => $to];
            $comparePeriod = $range === null ? null : ['date_from' => $range[0], 'date_to' => $range[1]];
            $title = self::TITLES[$statement].' — '.$from.' to '.$to;
        }

        if ($format) {
            $level = $data['level'] ?? 'standard';
            $hideZero = (bool) ($data['hide_zero'] ?? false);
            [$listExport, $rows] = match ($statement) {
                FinancialStatements::TRIAL_BALANCE => [$trialExport, $trialExport->rows($title, $result['rows'], $level, $hideZero)],
                BookListings::GENERAL_LEDGER, BookListings::DAY_BOOK => [$bookExport, $bookExport->rows($statement, $title, $result)],
                default => [$export, $export->rows($title, $result['rows'], $level, $hideZero, $comparePeriod !== null)],
            };

            return $exports->download($request, $format, $listExport, RowSource::fromRows($rows));
        }

        return ApiResponse::success([
            'statement' => $statement,
            'period' => $period,
            'compare' => $comparePeriod,
            'branch_id' => $data['branch_id'] ?? null,
            ...$result,
            'organization' => $this->letterhead($org, $organizations, $storefront, $media),
        ]);
    }

    /**
     * The name, contact details and logo printed at the top of the statement.
     *
     * @return array{name: string, legal_name: ?string, address: ?string, phone: ?string, email: ?string, tax_number: ?string, logo_url: ?string}
     */
    private function letterhead(string $org, OrganizationDirectory $organizations, StorefrontConfig $storefront, MediaLibrary $media): array
    {
        $profile = $organizations->summary($org) ?? [];
        // The shop's logo is the online store's (as on printed web-order invoices).
        $logoId = $storefront->theme()->settings['logo_media_id'] ?? null;
        $logo = is_string($logoId) ? ($media->refs([$logoId])[$logoId]['url'] ?? null) : null;

        return [
            'name' => $profile['name'] ?? '',
            'legal_name' => $profile['legal_name'] ?? null,
            'address' => $profile['address'] ?? null,
            'phone' => $profile['phone'] ?? null,
            'email' => $profile['email'] ?? null,
            'tax_number' => $profile['tax_number'] ?? null,
            'logo_url' => $logo,
        ];
    }
}
