<?php

namespace App\Modules\Accounting\Presentation\Http\Controllers;

use App\Modules\Accounting\Application\Actions\ManualLines;
use App\Modules\Accounting\Application\Actions\PostManualJournal;
use App\Modules\Accounting\Application\Actions\ReverseJournal;
use App\Modules\Accounting\Application\Actions\SaveAccount;
use App\Modules\Accounting\Application\Actions\SetOpeningBalances;
use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Accounting\Application\Queries\ChartQueries;
use App\Modules\Accounting\Application\Queries\JournalQueries;
use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Application\Services\AutomaticPosting;
use App\Modules\Accounting\Application\Services\BranchScope;
use App\Modules\Accounting\Domain\AccountType;
use App\Modules\Accounting\Domain\StatementGroup;
use App\Modules\Accounting\Infrastructure\Jobs\RepostJournals;
use App\Modules\Accounting\Infrastructure\Models\Account;
use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Accounting\Presentation\Http\Exports\LedgerExport;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * ACC1: the books — chart of accounts, journals (manual, reversal, opening balances), account
 * ledgers, accounting settings and the posting status of automatic journals.
 */
class AccountingController
{
    /** ACC2: money accounts and their bank details (asset accounts only, checked by SaveAccount). */
    private const MONEY_RULES = [
        'is_money' => ['sometimes', 'boolean'],
        'bank_name' => ['sometimes', 'nullable', 'string', 'max:120'],
        'account_number' => ['sometimes', 'nullable', 'string', 'max:40'],
        'bank_branch' => ['sometimes', 'nullable', 'string', 'max:120'],
        // ACC3b: the statement head (null = default); must suit the type (checked by SaveAccount).
        'statement_group' => ['sometimes', 'nullable', 'string', 'max:40'],
    ];

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly AccountingSettings $settings,
        private readonly BranchScope $scope,
    ) {}

    /**
     * Chart of accounts
     *
     * The tree (roots by code, `children`) with each account's `balance` as of `as_of` (default
     * today) on its normal side and `total_balance` including sub-accounts; `branch_id` filters.
     */
    public function accounts(Request $request, ChartQueries $chart): JsonResponse
    {
        $data = $request->validate(['as_of' => ['nullable', 'date_format:Y-m-d'], 'branch_id' => ['nullable', 'uuid']]);
        $org = $this->organization();
        $asOf = $data['as_of'] ?? $this->settings->today($org);

        return ApiResponse::success($chart->tree($org, $this->branches($request, $data), $asOf), meta: ['as_of' => $asOf]);
    }

    /**
     * Create an account
     *
     * `{code, name, type: asset|liability|equity|income|expense, parent_id?, is_active?}`; ACC2:
     * asset accounts also `is_money?, bank_name?, account_number?, bank_branch?` (else 422).
     */
    public function storeAccount(Request $request, SaveAccount $save): JsonResponse
    {
        $this->requireAllBranchesForChart($request);
        $data = $request->validate([
            'code' => ['required', 'string', 'max:20', 'regex:/^[A-Za-z0-9.\-]+$/'],
            'name' => ['required', 'string', 'max:120'],
            'type' => ['required', Rule::in(AccountType::ALL)],
            'parent_id' => ['nullable', 'uuid'],
            'is_active' => ['sometimes', 'boolean'],
            ...self::MONEY_RULES,
        ]);

        return ApiResponse::created($this->account($save($this->organization(), null, $data)));
    }

    /**
     * Edit an account
     *
     * Any of `{code, name, type, parent_id, is_active}`. System accounts cannot be retyped or
     * deactivated (ACCOUNT_SYSTEM); used accounts cannot be retyped (ACCOUNT_IN_USE).
     */
    public function updateAccount(Request $request, string $account, SaveAccount $save): JsonResponse
    {
        $this->requireAllBranchesForChart($request);
        $data = $request->validate([
            'code' => ['sometimes', 'string', 'max:20', 'regex:/^[A-Za-z0-9.\-]+$/'],
            'name' => ['sometimes', 'string', 'max:120'],
            'type' => ['sometimes', Rule::in(AccountType::ALL)],
            'parent_id' => ['sometimes', 'nullable', 'uuid'],
            'is_active' => ['sometimes', 'boolean'],
            ...self::MONEY_RULES,
        ]);

        return ApiResponse::success($this->account($save($this->organization(), $this->findAccount($account), $data)));
    }

    /**
     * Delete an account
     *
     * Only unused non-system accounts without sub-accounts (ACCOUNT_SYSTEM, ACCOUNT_IN_USE).
     */
    public function destroyAccount(Request $request, string $account, SaveAccount $save): JsonResponse
    {
        $this->requireAllBranchesForChart($request);
        $save->delete($this->findAccount($account));

        return ApiResponse::noContent();
    }

    /**
     * Journals
     *
     * Paginated, newest first. Filters: `date_from`, `date_to`, `source_type`, `kind`,
     * `account_id`, `search` (number, memo, source number), `branch_id`.
     */
    public function journals(Request $request, JournalQueries $journals): JsonResponse
    {
        $data = $request->validate([
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'],
            'source_type' => ['nullable', 'string', 'max:40'],
            'kind' => ['nullable', Rule::in(Journal::KINDS)],
            'account_id' => ['nullable', 'uuid'],
            'search' => ['nullable', 'string', 'max:100'],
            'branch_id' => ['nullable', 'uuid'],
        ]);
        $page = $journals->paginate($this->organization(), $this->branches($request, $data), $data, ListQuery::perPage($request));

        return ApiResponse::paginated($page, fn (Journal $j) => new JsonResource($journals->summary($j)));
    }

    /**
     * One journal
     *
     * With its lines (account code / name, party) and its source document.
     */
    public function journal(Request $request, string $journal, JournalQueries $journals): JsonResponse
    {
        return ApiResponse::success($journals->detail($this->findJournal($request, $journal)));
    }

    /**
     * Post a manual journal
     *
     * `{date, memo, branch_id?, lines: [{account_id, debit|credit, description?, party?: {type, id}}]}`
     * — at least two lines on active accounts that balance (JOURNAL_UNBALANCED, ACCOUNT_INACTIVE).
     * Requires an `Idempotency-Key`.
     */
    public function storeJournal(Request $request, PostManualJournal $post, JournalQueries $journals): JsonResponse
    {
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d'],
            'memo' => ['required', 'string', 'max:255'],
            'branch_id' => ['nullable', 'uuid'],
            ...ManualLines::rules(),
        ]);
        $this->checkBranch($request, $data);

        return ApiResponse::created($journals->detail($post($this->user($request), $this->organization(), $data)));
    }

    /**
     * Reverse a manual journal
     *
     * `{date, memo?}` → the reversing journal (JOURNAL_NOT_REVERSIBLE, JOURNAL_ALREADY_REVERSED).
     * Requires an `Idempotency-Key`.
     */
    public function reverseJournal(Request $request, string $journal, ReverseJournal $reverse, JournalQueries $journals): JsonResponse
    {
        $data = $request->validate(['date' => ['required', 'date_format:Y-m-d'], 'memo' => ['nullable', 'string', 'max:255']]);
        $reversal = $reverse($this->user($request), $this->findJournal($request, $journal), $data['date'], $data['memo'] ?? null);

        return ApiResponse::created($journals->detail($reversal));
    }

    /**
     * Opening balances in force
     *
     * The current (not reversed) opening journal for `branch_id` (or the whole organization), or null.
     */
    public function openingBalances(Request $request, JournalQueries $journals): JsonResponse
    {
        $data = $request->validate(['branch_id' => ['nullable', 'uuid']]);
        $this->checkBranch($request, $data);
        $journal = SetOpeningBalances::current($this->organization(), $data['branch_id'] ?? null);

        return ApiResponse::success($journal === null ? null : $journals->detail($journal));
    }

    /**
     * Set opening balances
     *
     * `{date, branch_id?, memo?, lines: [{account_id, debit|credit}]}` → one `opening` journal,
     * balanced against Opening balance equity; replaces (reverses) the one in force. Zero lines
     * are skipped. Requires an `Idempotency-Key`.
     */
    public function setOpeningBalances(Request $request, SetOpeningBalances $set, JournalQueries $journals): JsonResponse
    {
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d'],
            'branch_id' => ['nullable', 'uuid'],
            'memo' => ['nullable', 'string', 'max:255'],
            ...ManualLines::rules('lines', 1),
        ]);
        $this->checkBranch($request, $data);
        $journal = $set($this->user($request), $this->organization(), $data);

        return ApiResponse::created($journal === null ? null : $journals->detail($journal));
    }

    /**
     * Account ledger
     *
     * `date_from`, `date_to` (default: this month), `branch_id` → `{account, opening_balance,
     * lines (with running balance), total_debit, total_credit, closing_balance}`.
     * `?export=csv|xlsx|pdf` downloads it (list `account-ledger`, opening and closing rows included).
     */
    public function ledger(Request $request, string $account, ChartQueries $chart, ListExporter $exports, LedgerExport $export): Response
    {
        $data = $request->validate([
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:date_from'],
            'branch_id' => ['nullable', 'uuid'],
        ]);
        $today = CarbonImmutable::createFromFormat('!Y-m-d', $this->settings->today($this->organization()));
        $ledger = $chart->ledger(
            $this->findAccount($account),
            $this->branches($request, $data),
            $data['date_from'] ?? $today->startOfMonth()->toDateString(),
            $data['date_to'] ?? $today->toDateString(),
        );

        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, $export, RowSource::fromRows($export->rows($ledger)));
        }

        return ApiResponse::success($ledger);
    }

    /**
     * Accounting settings
     *
     * `{fiscal_year_start_month, posting_enabled, posted_from, locked_through, current_fiscal_year_start}`.
     */
    public function settings(): JsonResponse
    {
        return ApiResponse::success($this->settingsPayload($this->organization()));
    }

    /**
     * Change accounting settings
     *
     * Any of `{fiscal_year_start_month: 1–12, posting_enabled, posted_from: Y-m-d|null,
     * locked_through: Y-m-d|null}` — ACC2: locked_through (not in the future; null or an
     * earlier day unlocks) refuses journals dated on or before it (PERIOD_LOCKED).
     */
    public function updateSettings(Request $request, AuditTrail $audit): JsonResponse
    {
        $this->scope->requireAllBranches($this->user($request), 'Accounting settings cover every branch; changing them needs access to all branches.');
        $org = $this->organization();
        $data = $request->validate([
            'fiscal_year_start_month' => ['sometimes', 'integer', 'between:1,12'],
            'posting_enabled' => ['sometimes', 'boolean'],
            'posted_from' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'locked_through' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'before_or_equal:'.$this->settings->today($org)],
        ]);
        $old = $this->settings->get($org);
        DB::transaction(function () use ($org, $data, $old, $audit) {
            $this->settings->update($org, $data);
            $audit->record('accounting.settings_updated', null, old: $old, new: $this->settings->get($org));
        });

        return ApiResponse::success($this->settingsPayload($org));
    }

    /**
     * Posting status
     *
     * `{failures: [{source_type, source_id, error, attempts, last_attempt_at}], unposted_counts: {source_type: n}}`.
     */
    public function postingStatus(AutomaticPosting $posting): JsonResponse
    {
        return ApiResponse::success($posting->status($this->organization()));
    }

    /**
     * Re-post
     *
     * `{from?: Y-m-d, source_type?}` — queues the scan that posts every document (on or after
     * `from`, default posted_from) still without a journal. 202.
     */
    public function repost(Request $request, PostingRules $rules): JsonResponse
    {
        $this->scope->requireAllBranches($this->user($request), 'Re-posting covers every branch; it needs access to all branches.');
        $data = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'source_type' => ['nullable', 'string', Rule::in(array_keys($rules->all()))],
        ]);
        $org = $this->organization();
        $this->settings->get($org);
        RepostJournals::dispatch($org, $data['from'] ?? null, $data['source_type'] ?? null);

        return ApiResponse::success(['queued' => true], 202);
    }

    /**
     * @return array<string, mixed>
     */
    private function settingsPayload(string $org): array
    {
        $settings = $this->settings->get($org);

        return $settings + ['current_fiscal_year_start' => $this->settings->fiscalYearStart($org, $this->settings->today($org))];
    }

    /**
     * @return array<string, mixed>
     */
    private function account(Account $account): array
    {
        return [
            'id' => $account->id,
            'code' => $account->code,
            'name' => $account->name,
            'type' => $account->type,
            'parent_id' => $account->parent_id,
            'system_key' => $account->system_key,
            'is_system' => $account->system_key !== null,
            'is_active' => $account->is_active,
            'is_money' => (bool) ($account->is_money ?? false),
            'bank_name' => $account->bank_name,
            'account_number' => Account::maskNumber($account->account_number),
            'bank_branch' => $account->bank_branch,
            'statement_group' => $account->statement_group,
            'effective_statement_group' => StatementGroup::effective($account->type, $account->system_key, $account->statement_group),
        ];
    }

    private function findAccount(string $id): Account
    {
        $this->settings->get($this->organization());

        return Account::query()->where('organization_id', $this->organization())->find($id) ?? throw new NotFoundHttpException;
    }

    private function findJournal(Request $request, string $id): Journal
    {
        $journal = Journal::query()->where('organization_id', $this->organization())->find($id) ?? throw new NotFoundHttpException;
        $branches = $this->scope->resolve($this->user($request), $this->organization(), null);
        if ($branches !== null && ! in_array($journal->branch_id, $branches, true)) {
            throw new NotFoundHttpException;
        }

        return $journal;
    }

    /**
     * @param  array<string, mixed>  $data
     * @return list<string>|null
     */
    private function branches(Request $request, array $data): ?array
    {
        $org = $this->organization();
        $this->settings->get($org);

        return $this->scope->resolve($this->user($request), $org, $data['branch_id'] ?? null);
    }

    /**
     * A branch given to a write must be the organization's and accessible; AC-01: no branch means
     * the whole organization, which needs access to all branches.
     *
     * @param  array<string, mixed>  $data
     */
    private function checkBranch(Request $request, array $data): void
    {
        if (($data['branch_id'] ?? null) !== null) {
            $this->scope->resolve($this->user($request), $this->organization(), $data['branch_id']);
        } else {
            $this->scope->requireAllBranches($this->user($request), 'Entries without a branch cover the whole organization; choose a branch or ask for access to all branches.');
        }
    }

    /** AC-01: the chart of accounts is shared by every branch. */
    private function requireAllBranchesForChart(Request $request): void
    {
        $this->scope->requireAllBranches($this->user($request), 'The chart of accounts covers every branch; changing it needs access to all branches.');
    }

    private function organization(): string
    {
        return $this->tenant->requireOrganization();
    }

    private function user(Request $request): TenantUser
    {
        /** @var TenantUser */
        return $request->user();
    }
}
