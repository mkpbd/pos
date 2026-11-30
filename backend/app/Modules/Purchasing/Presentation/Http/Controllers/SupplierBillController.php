<?php

namespace App\Modules\Purchasing\Presentation\Http\Controllers;

use App\Modules\Purchasing\Application\Actions\ApplySupplierCredit;
use App\Modules\Purchasing\Application\Queries\SupplierSettlement;
use App\Modules\Purchasing\Infrastructure\Models\SupplierAllocation;
use App\Modules\Purchasing\Presentation\Http\Exports\SupplierBillsExport;
use App\Modules\Purchasing\Presentation\Http\Requests\ApplySupplierCreditRequest;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * SC4a: supplier bills paid bill by bill — the bills list, a supplier's credits (advance) and
 * applying / unapplying credit.
 */
class SupplierBillController
{
    public function __construct(private readonly SupplierSettlement $settlement) {}

    /**
     * Supplier bills
     *
     * Receipts, receipt charges, landed cost vouchers, refunds and opening balances with what
     * is paid and open, oldest due date first. Filters: `supplier_id`, `status` (open — default |
     * paid | all), `due` (all — default | overdue | this_week: due today … in 6 days), `branch_id`.
     * Row: `{type, id, number, reference, receipt_id, supplier {id, name}, branch_id, date, due_date,
     * days_overdue, amount, paid, open, status (open | partly_paid | paid)}`.
     */
    public function index(Request $request, ListExporter $exports): Response
    {
        $filters = $request->validate([
            'supplier_id' => ['sometimes', 'uuid'],
            'branch_id' => ['sometimes', 'uuid'],
            'status' => ['sometimes', Rule::in(['open', 'paid', 'all'])],
            'due' => ['sometimes', Rule::in(['overdue', 'this_week', 'all'])],
        ]);
        $query = $this->settlement->billsQuery($this->user($request), $filters);

        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, SupplierBillsExport::class, RowSource::fromQuery($query, fn (Collection $rows) => $this->settlement->presentBills($rows)));
        }
        $page = $query->paginate(ListQuery::perPage($request));
        $page->setCollection(collect($this->settlement->presentBills(collect($page->items()))));

        return ApiResponse::paginated($page, fn (array $row) => new JsonResource($row));
    }

    /**
     * A supplier's credits and advance
     *
     * Payments, purchase returns and an opening advance, newest first, each with `amount`,
     * `allocated`, `unallocated` and its allocations; `advance` (= `unallocated_total`) is what
     * is not applied to any bill.
     */
    public function credits(Request $request, string $supplierId, SupplierDirectory $suppliers, TenantContext $tenant): JsonResponse
    {
        $supplier = $suppliers->find($supplierId, $tenant->requireOrganization()) ?? throw new NotFoundHttpException;

        return ApiResponse::success(['supplier' => ['id' => $supplier['id'], 'code' => $supplier['code'], 'name' => $supplier['name']]]
            + $this->settlement->credits($this->user($request), $supplierId));
    }

    /**
     * Apply a credit to bills
     *
     * `{credit_type (payment | purchase_return | opening_balance), credit_id, allocations: [{debit_type, debit_id, amount}]}`:
     * each amount ≤ the bill's open amount, all together ≤ the credit's unallocated amount.
     * Requires an `Idempotency-Key`.
     */
    public function apply(ApplySupplierCreditRequest $request, string $supplierId, ApplySupplierCredit $apply): JsonResponse
    {
        $allocations = $apply->apply($this->user($request), $supplierId, $request->validated());

        return ApiResponse::created(array_map(fn (SupplierAllocation $a) => [
            'id' => $a->id,
            'credit_type' => $a->credit_type,
            'credit_id' => $a->credit_id,
            'debit_type' => $a->debit_type,
            'debit_id' => $a->debit_id,
            'amount' => $a->amount,
            'allocated_on' => $a->allocated_on->toDateString(),
        ], $allocations));
    }

    /**
     * Unapply an allocation
     *
     * The bill re-opens and the credit's amount is free again (an advance).
     */
    public function unapply(Request $request, SupplierAllocation $supplierAllocation, ApplySupplierCredit $apply): JsonResponse
    {
        $apply->unapply($this->user($request), $supplierAllocation);

        return ApiResponse::noContent();
    }

    private function user(Request $request): TenantUser
    {
        /** @var TenantUser */
        return $request->user();
    }
}
