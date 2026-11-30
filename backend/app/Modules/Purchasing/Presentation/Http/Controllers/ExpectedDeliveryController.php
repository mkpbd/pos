<?php

namespace App\Modules\Purchasing\Presentation\Http\Controllers;

use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Purchasing\Application\Actions\TrackPurchaseOrderDelivery;
use App\Modules\Purchasing\Application\Queries\ExpectedDeliveries;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrder;
use App\Modules\Purchasing\Presentation\Http\Exports\ExpectedDeliveriesExport;
use App\Modules\Purchasing\Presentation\Http\Support\PurchasingPresenter;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;

/**
 * SC5: late deliveries — the expected deliveries list and chasing an open purchase order.
 */
class ExpectedDeliveryController
{
    public function __construct(
        private readonly PurchasingPresenter $presenter,
        private readonly ExpectedDeliveries $deliveries,
        private readonly OrganizationDate $dates,
    ) {}

    /**
     * Expected deliveries
     *
     * Ordered / partly received purchase orders in the user's branches. `view`: `overdue`
     * (expected before today), `today`, `this_week` (today and the next six days) or `all_open`
     * (default; also orders without an expected date). Filters `supplier_id`, `branch_id`;
     * `search` matches the order number. By expected date (none last). Exportable (`export`).
     */
    public function index(Request $request, ListExporter $exports): Response
    {
        $data = $request->validate([
            'view' => ['sometimes', Rule::in(ExpectedDeliveries::VIEWS)],
            'supplier_id' => ['sometimes', 'uuid'],
            'branch_id' => ['sometimes', 'uuid'],
            'search' => ['sometimes', 'nullable', 'string', 'max:100'],
        ]);
        $today = $this->dates->today();
        $query = $this->deliveries->query($data['view'] ?? 'all_open', $today, $data['supplier_id'] ?? null, $data['branch_id'] ?? null);
        $this->presenter->scopeBranches($query, $this->user($request));
        $search = trim((string) ($data['search'] ?? ''));
        if ($search !== '') {
            $query->whereLike('number', '%'.addcslashes($search, '%_\\').'%');
        }

        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, ExpectedDeliveriesExport::class, RowSource::fromQuery($query, fn (Collection $orders) => $this->deliveries->rows($orders, $today)));
        }
        $page = $query->paginate(ListQuery::perPage($request));
        $rows = collect($this->deliveries->rows(collect($page->items()), $today))->keyBy('id');

        return ApiResponse::paginated($page, fn (PurchaseOrder $o) => new JsonResource($rows[$o->id]), ['today' => $today]);
    }

    /**
     * Change the expected delivery date
     *
     * Open orders only (else 422 `PURCHASE_ORDER_NOT_OPEN`). Records the change with its reason;
     * the first change keeps the promised date as `original_expected_date`. Returns the order's
     * delivery tracking (as on the order detail).
     */
    public function changeExpectedDate(Request $request, PurchaseOrder $order, TrackPurchaseOrderDelivery $track): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $order->branch_id);
        $data = $request->validate([
            'expected_date' => ['required', 'date_format:Y-m-d'],
            'reason' => ['required', 'string', 'max:500'],
        ]);
        $updated = $track->changeExpectedDate($order, $data['expected_date'], $data['reason']);

        return ApiResponse::success(['expected_date' => $updated->expected_date?->toDateString()] + $this->deliveries->tracking($updated));
    }

    /**
     * Add a follow-up note
     *
     * Open orders only. `next_follow_up_on` (optional, today or later) puts the order in the
     * daily "Overdue purchase orders" alert on that day.
     */
    public function followUp(Request $request, PurchaseOrder $order, TrackPurchaseOrderDelivery $track): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $order->branch_id);
        $data = $request->validate([
            'note' => ['required', 'string', 'max:1000'],
            'next_follow_up_on' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
        ]);
        $track->addFollowUp($order, $data['note'], $data['next_follow_up_on'] ?? null);

        return ApiResponse::created($this->deliveries->tracking($order->refresh()));
    }

    /**
     * E-mail the supplier a reminder
     *
     * Open orders only. The purchase order PDF is attached; subject "Reminder: purchase order
     * {number} was due on {date}". `to` defaults to the supplier's address; `message` is added to
     * the text. Recorded as a follow-up. At most once per order and day: 429 `REMINDER_ALREADY_SENT`.
     */
    public function remind(Request $request, PurchaseOrder $order, TrackPurchaseOrderDelivery $track): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $order->branch_id);
        $data = $request->validate([
            'to' => ['sometimes', 'nullable', 'string', 'email', 'max:255'],
            'message' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);
        $track->remind($order, $data['to'] ?? null, $data['message'] ?? null);

        return ApiResponse::success($this->deliveries->tracking($order->refresh()));
    }

    private function user(Request $request): TenantUser
    {
        /** @var TenantUser */
        return $request->user();
    }
}
