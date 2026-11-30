<?php

namespace App\Modules\Purchasing\Presentation\Http\Controllers;

use App\Modules\Purchasing\Application\Actions\PostGoodsReceipt;
use App\Modules\Purchasing\Application\Actions\PostPurchaseReturn;
use App\Modules\Purchasing\Infrastructure\Documents\GoodsReceiptDocument;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseReturn;
use App\Modules\Purchasing\Presentation\Http\Exports\GoodsReceiptsExport;
use App\Modules\Purchasing\Presentation\Http\Exports\PurchaseReturnsExport;
use App\Modules\Purchasing\Presentation\Http\Requests\PostDirectPurchaseReturnRequest;
use App\Modules\Purchasing\Presentation\Http\Requests\PostGoodsReceiptRequest;
use App\Modules\Purchasing\Presentation\Http\Requests\PostPurchaseReturnRequest;
use App\Modules\Purchasing\Presentation\Http\Support\PurchasingPresenter;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;
use Symfony\Component\HttpFoundation\Response;

/**
 * Goods receipts (purchases) and the returns booked against them.
 */
class GoodsReceiptController
{
    public function __construct(private readonly PurchasingPresenter $presenter) {}

    /**
     * Purchase history
     *
     * Filters: `supplier_id`, `purchase_order_id`, `branch_id` (SC3), `from`/`to` (invoice date); `search` matches
     * our number or the supplier's invoice number.
     */
    public function index(Request $request, ListExporter $exports): Response
    {
        $request->validate([
            'supplier_id' => ['sometimes', 'uuid'],
            'purchase_order_id' => ['sometimes', 'uuid'],
            'branch_id' => ['sometimes', 'uuid'],
            'from' => ['sometimes', 'date'],
            'to' => ['sometimes', 'date', 'after_or_equal:from'],
        ]);
        $query = GoodsReceipt::query()
            ->when($request->query('supplier_id'), fn (Builder $q, string $v) => $q->where('supplier_id', $v))
            // SC3: the landed cost voucher editor picks receipts of one branch.
            ->when($request->query('branch_id'), fn (Builder $q, string $v) => $q->where('branch_id', $v))
            ->when($request->query('purchase_order_id'), fn (Builder $q, string $v) => $q->where('purchase_order_id', $v))
            ->when($request->query('from'), fn (Builder $q, string $v) => $q->where('invoice_date', '>=', $v))
            ->when($request->query('to'), fn (Builder $q, string $v) => $q->where('invoice_date', '<=', $v));
        $this->presenter->scopeBranches($query, $this->user($request));

        ListQuery::apply($query, $request, sortable: ['created_at', 'invoice_date', 'number', 'total'], searchable: ['number', 'supplier_invoice_number']);
        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, GoodsReceiptsExport::class, RowSource::fromQuery($query, fn (Collection $receipts) => $receipts->map($this->presenter->headers($receipts))));
        }
        $page = $query->paginate(ListQuery::perPage($request));
        $header = $this->presenter->headers(collect($page->items()));

        return ApiResponse::paginated($page, fn (GoodsReceipt $r) => new JsonResource($header($r)));
    }

    /**
     * Post a goods receipt
     *
     * SC4b: `bill_discount` {type: amount|percent, value} is spread over the lines; lines priced
     * above their order line by more than the tolerance need `purchases.approve` and
     * `approve_variance: true` (else 422 PRICE_VARIANCE). The response carries `warnings`
     * (direct receipts priced above the supplier's catalog; information only).
     */
    public function store(PostGoodsReceiptRequest $request, PostGoodsReceipt $post): JsonResponse
    {
        $receipt = $post($this->user($request), $request->validated());

        return ApiResponse::created($this->presenter->document($receipt) + ['warnings' => $post->warnings]);
    }

    public function show(Request $request, GoodsReceipt $receipt): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $receipt->branch_id);

        return ApiResponse::success($this->presenter->document($receipt));
    }

    /**
     * The goods receipt PDF (ST2b)
     */
    public function pdf(Request $request, GoodsReceipt $receipt, GoodsReceiptDocument $document, SupplierDirectory $suppliers): Response
    {
        $this->presenter->assertVisible($this->user($request), $receipt->branch_id);
        $supplier = $suppliers->contacts($receipt->organization_id, [$receipt->supplier_id])[$receipt->supplier_id];

        return response($document->render($receipt), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'inline; filename="'.GoodsReceiptDocument::filename($receipt, $supplier).'"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    public function returns(Request $request, ListExporter $exports): Response
    {
        $request->validate(['supplier_id' => ['sometimes', 'uuid'], 'goods_receipt_id' => ['sometimes', 'uuid']]);
        $query = PurchaseReturn::query()
            ->when($request->query('supplier_id'), fn (Builder $q, string $v) => $q->where('supplier_id', $v))
            ->when($request->query('goods_receipt_id'), fn (Builder $q, string $v) => $q->where('goods_receipt_id', $v));
        $this->presenter->scopeBranches($query, $this->user($request));

        ListQuery::apply($query, $request, sortable: ['created_at', 'number', 'total'], searchable: ['number']);
        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, PurchaseReturnsExport::class, RowSource::fromQuery($query, fn (Collection $returns) => $returns->map($this->presenter->headers($returns))));
        }
        $page = $query->paginate(ListQuery::perPage($request));
        $header = $this->presenter->headers(collect($page->items()));

        return ApiResponse::paginated($page, fn (PurchaseReturn $r) => new JsonResource($header($r)));
    }

    public function storeReturn(PostPurchaseReturnRequest $request, GoodsReceipt $receipt, PostPurchaseReturn $post): JsonResponse
    {
        return ApiResponse::created($this->presenter->document($post($this->user($request), $receipt, $request->validated())));
    }

    /**
     * Return goods without a goods receipt (ST2a)
     *
     * Stock leaves at the current average cost; `unit_cost` (the supplier's credit per unit,
     * before tax) defaults to it. Batch-tracked products need `batch_id`.
     */
    public function storeDirectReturn(PostDirectPurchaseReturnRequest $request, PostPurchaseReturn $post): JsonResponse
    {
        return ApiResponse::created($this->presenter->document($post->direct($this->user($request), $request->validated())));
    }

    public function showReturn(Request $request, PurchaseReturn $purchaseReturn): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $purchaseReturn->branch_id);

        return ApiResponse::success($this->presenter->document($purchaseReturn));
    }

    private function user(Request $request): TenantUser
    {
        /** @var TenantUser */
        return $request->user();
    }
}
