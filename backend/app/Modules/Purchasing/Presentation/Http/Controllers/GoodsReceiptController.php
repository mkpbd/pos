<?php

namespace App\Modules\Purchasing\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Inventory\Application\Queries\PutAwayList;
use App\Modules\Inventory\Infrastructure\Documents\PutAwayDocument;
use App\Modules\Purchasing\Application\Actions\DiscardGoodsReceipt;
use App\Modules\Purchasing\Application\Actions\PostGoodsReceipt;
use App\Modules\Purchasing\Application\Actions\PostPurchaseReturn;
use App\Modules\Purchasing\Domain\GoodsReceiptStatus;
use App\Modules\Purchasing\Infrastructure\Documents\GoodsReceiptDocument;
use App\Modules\Purchasing\Infrastructure\Documents\RejectionNoteDocument;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceiptLine;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseReturn;
use App\Modules\Purchasing\Presentation\Http\Exports\GoodsReceiptsExport;
use App\Modules\Purchasing\Presentation\Http\Exports\PurchaseReturnsExport;
use App\Modules\Purchasing\Presentation\Http\Requests\PostDirectPurchaseReturnRequest;
use App\Modules\Purchasing\Presentation\Http\Requests\PostGoodsReceiptRequest;
use App\Modules\Purchasing\Presentation\Http\Requests\PostPurchaseReturnRequest;
use App\Modules\Purchasing\Presentation\Http\Support\PurchasingPresenter;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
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
use Illuminate\Validation\Rule;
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
     * Filters: `supplier_id`, `purchase_order_id`, `branch_id` (SC3), `from`/`to` (invoice date), `status` (SC5:
     * posted | awaiting_inspection); `search` matches our number or the supplier's invoice number.
     */
    public function index(Request $request, ListExporter $exports): Response
    {
        $request->validate([
            'supplier_id' => ['sometimes', 'uuid'],
            'purchase_order_id' => ['sometimes', 'uuid'],
            'branch_id' => ['sometimes', 'uuid'],
            'from' => ['sometimes', 'date'],
            'to' => ['sometimes', 'date', 'after_or_equal:from'],
            'status' => ['sometimes', Rule::enum(GoodsReceiptStatus::class)],
        ]);
        $query = GoodsReceipt::query()
            ->when($request->query('status'), fn (Builder $q, string $v) => $q->where('status', $v))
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
     *
     * SC5: lines may reject part of the delivered `quantity` (`rejected_quantity`, `rejection_reason`,
     * `rejection_note`); only the accepted quantity is stocked and billed. With `inspection_required`
     * on, the receipt is created `awaiting_inspection` and nothing is posted until it is inspected.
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

    /**
     * Put-away list of a receipt (SC7)
     *
     * `{receipt: {id, number, store}, lines: [...]}`: accepted + bonus quantity per line with the
     * variant's primary and overflow locations in the receiving store, in location order (no
     * location last, `location` null). `?format=pdf` returns the PDF. A receipt awaiting
     * inspection → 422 `PUT_AWAY_UNAVAILABLE`.
     */
    public function putAway(Request $request, GoodsReceipt $receipt, PutAwayList $list, PutAwayDocument $document, SupplierDirectory $suppliers, BranchDirectory $branches): Response
    {
        $request->validate(['format' => ['sometimes', 'in:json,pdf']]);
        $this->presenter->assertVisible($this->user($request), $receipt->branch_id);
        if ($receipt->status !== GoodsReceiptStatus::Posted) {
            throw new BusinessRuleViolation('PUT_AWAY_UNAVAILABLE', 'Inspect the receipt first: nothing is put away before the quality check.');
        }
        $lines = $list->lines($receipt->organization_id, $receipt->store_id, $receipt->lines()->get()->map(fn (GoodsReceiptLine $l) => [
            'variant_id' => $l->variant_id,
            'batch_id' => $l->batch_id,
            'quantity' => Decimal::add($l->accepted_quantity, $l->bonus_quantity, 3),
        ])->all());
        $store = $branches->storeSummaries($receipt->organization_id, [$receipt->store_id])[$receipt->store_id] ?? null;

        if ($request->query('format') === 'pdf') {
            $supplier = $suppliers->contacts($receipt->organization_id, [$receipt->supplier_id])[$receipt->supplier_id] ?? null;

            return response($document->render($receipt->organization_id, [
                'number' => $receipt->number,
                'store' => $store === null ? '' : $store['name'].' — '.$store['branch_name'],
                'source_label' => 'Supplier',
                'source' => trim(($supplier['name'] ?? '').($receipt->supplier_invoice_number ? ' · '.__('documents.invoice').' '.$receipt->supplier_invoice_number : '')),
                'date' => $receipt->created_at,
            ], $lines), 200, [
                'Content-Type' => 'application/pdf',
                'Content-Disposition' => 'inline; filename="'.PutAwayDocument::filename($receipt->number).'"',
                'Cache-Control' => 'no-store, private',
            ]);
        }

        return ApiResponse::success([
            'receipt' => ['id' => $receipt->id, 'number' => $receipt->number, 'store' => $store],
            'lines' => $lines,
        ]);
    }

    /**
     * Inspect a receipt awaiting inspection (SC5)
     *
     * `lines`: {line_id, rejected_quantity, rejection_reason, rejection_note?, serials?} per line with
     * rejections (lines left out are accepted in full; serial-tracked lines with a rejection name the
     * accepted serials). Posts the receipt like a one-step receipt. Idempotent: a posted receipt is
     * returned unchanged.
     */
    public function inspect(Request $request, GoodsReceipt $receipt, PostGoodsReceipt $post): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $receipt->branch_id);
        $data = $request->validate([
            'lines' => ['sometimes', 'array', 'max:500'],
            'lines.*.line_id' => ['required', 'uuid'],
            ...PostGoodsReceiptRequest::rejectionRules('lines.*'),
            'lines.*.serials' => ['sometimes', 'nullable', 'array', 'max:10000'],
            'lines.*.serials.*' => ['string', 'max:100'],
        ]);

        return ApiResponse::success($this->presenter->document($post->inspect($this->user($request), $receipt, $data['lines'] ?? [])));
    }

    /**
     * Discard a receipt awaiting inspection (SC5)
     */
    public function discard(Request $request, GoodsReceipt $receipt, DiscardGoodsReceipt $discard): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $receipt->branch_id);
        $discard($this->user($request), $receipt);

        return ApiResponse::success(['id' => $receipt->id, 'discarded' => true]);
    }

    /**
     * The rejection note of a receipt with rejected lines, as PDF (SC5)
     */
    public function rejectionNote(Request $request, GoodsReceipt $receipt, RejectionNoteDocument $document, SupplierDirectory $suppliers): Response
    {
        $this->presenter->assertVisible($this->user($request), $receipt->branch_id);
        $supplier = $suppliers->contacts($receipt->organization_id, [$receipt->supplier_id])[$receipt->supplier_id];

        return response($document->render($receipt), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'inline; filename="'.RejectionNoteDocument::filename($receipt, $supplier).'"',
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
