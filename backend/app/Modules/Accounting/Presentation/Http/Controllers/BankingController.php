<?php

namespace App\Modules\Accounting\Presentation\Http\Controllers;

use App\Modules\Accounting\Application\Actions\ReconcileBank;
use App\Modules\Accounting\Application\Actions\TransferMoney;
use App\Modules\Accounting\Application\Queries\JournalQueries;
use App\Modules\Accounting\Application\Queries\ReconciliationQueries;
use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Application\Services\BranchScope;
use App\Modules\Accounting\Infrastructure\Models\BankReconciliation;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * ACC2 §1: money transfers between money accounts and bank reconciliation. A reconciliation
 * covers every branch's lines of the account, so it needs access to all branches.
 */
class BankingController
{
    private const AMOUNT = ['numeric', 'max:9999999999999999', 'decimal:0,2'];

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly AccountingSettings $settings,
        private readonly BranchScope $scope,
    ) {}

    /**
     * Transfer money
     *
     * `{date, from_account_id, to_account_id, amount, branch_id?, memo, fee_amount?, fee_account_id?}`
     * — both money accounts, different; amount > 0; the fee account an expense account. One
     * manual journal (source type `transfer`): Dr to / Cr from, and Dr fee / Cr from. Requires an
     * `Idempotency-Key`. Returns the journal.
     */
    public function transfer(Request $request, TransferMoney $transfer, JournalQueries $journals): JsonResponse
    {
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d'],
            'from_account_id' => ['required', 'uuid'],
            'to_account_id' => ['required', 'uuid', 'different:from_account_id'],
            'amount' => ['required', ...self::AMOUNT, 'gt:0'],
            'branch_id' => ['nullable', 'uuid'],
            'memo' => ['required', 'string', 'max:255'],
            'fee_amount' => ['nullable', ...self::AMOUNT, 'min:0'],
            'fee_account_id' => ['nullable', 'uuid'],
        ]);
        if (($data['branch_id'] ?? null) !== null) {
            $this->scope->resolve($this->user($request), $this->organization(), $data['branch_id']);
        } else {
            $this->scope->requireAllBranches($this->user($request), 'Entries without a branch cover the whole organization; choose a branch or ask for access to all branches.');
        }

        return ApiResponse::created($journals->detail($transfer($this->user($request), $this->organization(), $data)));
    }

    /**
     * Bank reconciliations
     *
     * Paginated, latest statement first; `account_id` filters.
     */
    public function index(Request $request, ReconciliationQueries $queries): JsonResponse
    {
        $data = $request->validate(['account_id' => ['nullable', 'uuid']]);
        $this->requireAllBranches($request);
        $page = $queries->paginate($this->organization(), $data['account_id'] ?? null, ListQuery::perPage($request));

        return ApiResponse::paginated($page, fn (BankReconciliation $r) => new JsonResource($queries->summary($r)));
    }

    /**
     * Start a reconciliation
     *
     * `{account_id, statement_date, statement_balance}` — a money account; 409 RECONCILIATION_OPEN
     * when the account already has a draft.
     */
    public function store(Request $request, ReconcileBank $reconcile, ReconciliationQueries $queries): JsonResponse
    {
        $data = $request->validate([
            'account_id' => ['required', 'uuid'],
            'statement_date' => ['required', 'date_format:Y-m-d'],
            'statement_balance' => ['required', 'numeric', 'between:-9999999999999999,9999999999999999', 'decimal:0,2'],
        ]);
        $this->requireAllBranches($request);

        return ApiResponse::created($queries->detail($reconcile->open($this->user($request), $this->organization(), $data)));
    }

    /**
     * One reconciliation
     *
     * With `opening_balance`, `candidates` (id, date, journal_id, journal_number, memo, source,
     * debit, credit, ticked), `cleared_balance`, `difference` and `can_undo`.
     */
    public function show(Request $request, string $reconciliation, ReconciliationQueries $queries): JsonResponse
    {
        return ApiResponse::success($queries->detail($this->find($request, $reconciliation)));
    }

    /**
     * Change a draft's statement
     *
     * `{statement_date?, statement_balance?}`; lines dated after a new statement date are unticked.
     */
    public function update(Request $request, string $reconciliation, ReconcileBank $reconcile, ReconciliationQueries $queries): JsonResponse
    {
        $data = $request->validate([
            'statement_date' => ['sometimes', 'date_format:Y-m-d'],
            'statement_balance' => ['sometimes', 'numeric', 'between:-9999999999999999,9999999999999999', 'decimal:0,2'],
        ]);

        return ApiResponse::success($queries->detail($reconcile->update($this->find($request, $reconciliation), $data)));
    }

    /**
     * Tick lines
     *
     * `{journal_line_ids: []}` replaces a draft's ticked lines.
     */
    public function lines(Request $request, string $reconciliation, ReconcileBank $reconcile, ReconciliationQueries $queries): JsonResponse
    {
        $data = $request->validate([
            'journal_line_ids' => ['present', 'array', 'max:5000'],
            'journal_line_ids.*' => ['uuid'],
        ]);

        return ApiResponse::success($queries->detail($reconcile->tick($this->find($request, $reconciliation), $data['journal_line_ids'])));
    }

    /**
     * Finish a reconciliation
     *
     * Only with no difference (422 RECONCILIATION_NOT_BALANCED); its lines become reconciled.
     */
    public function finish(Request $request, string $reconciliation, ReconcileBank $reconcile, ReconciliationQueries $queries): JsonResponse
    {
        return ApiResponse::success($queries->detail($reconcile->finish($this->user($request), $this->find($request, $reconciliation))));
    }

    /**
     * Undo a finished reconciliation
     *
     * Only the account's latest finished one (RECONCILIATION_NOT_LATEST); it returns to draft.
     */
    public function undo(Request $request, string $reconciliation, ReconcileBank $reconcile, ReconciliationQueries $queries): JsonResponse
    {
        return ApiResponse::success($queries->detail($reconcile->undo($this->find($request, $reconciliation))));
    }

    /**
     * Delete a draft reconciliation
     */
    public function destroy(Request $request, string $reconciliation, ReconcileBank $reconcile): JsonResponse
    {
        $reconcile->delete($this->find($request, $reconciliation));

        return ApiResponse::noContent();
    }

    private function find(Request $request, string $id): BankReconciliation
    {
        $this->requireAllBranches($request);

        return BankReconciliation::query()->where('organization_id', $this->organization())->find($id) ?? throw new NotFoundHttpException;
    }

    private function requireAllBranches(Request $request): void
    {
        $this->settings->get($this->organization());
        if ($this->user($request)->accessibleBranchIds() !== null) {
            throw new AccessDeniedHttpException('Bank reconciliation covers every branch; it needs access to all branches.');
        }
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
