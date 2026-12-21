<?php

namespace App\Modules\Orders\Presentation\Http\Controllers;

use App\Modules\Orders\Application\Actions\BuildOrderPickList;
use App\Modules\Orders\Infrastructure\Documents\OrderPickListDocument;
use App\Modules\Orders\Presentation\Http\Support\OrderAccess;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;

class OrderPickListController
{
    /**
     * Web-order pick list (SC7)
     *
     * `{order_ids: [uuid, …] (1–100), store_id?: uuid, mark_processing?: bool}` — `web_orders.view`
     * (`mark_processing` also needs `web_orders.manage`). Every order must be `confirmed` or
     * `processing` (else 422 `PICK_LIST_INVALID_STATUS`) and fulfilled from `store_id` (default:
     * the first order's store; else 422 `PICK_LIST_MIXED_STORES`), both with `details.numbers`.
     * An id that is not an order of this organization: 404. `mark_processing` moves the
     * confirmed orders to processing (all or none). Returns `{store: {id, name, branch_name},
     * generated_at, order_count, marked_processing: [number], lines: [{location, location_label
     * ("No location" when unassigned), overflow_locations, variant_id, product_name,
     * variant_name, sku, barcode, batch: {id, batch_number, expires_on}|null, quantity, orders:
     * [{order_id, number, quantity}]}], orders: [{id, number, status, customer_name,
     * item_count, line_count}]}`; lines in walking order (primary location `sort_order`, code,
     * product name; unassigned last). `?format=pdf`: the same as an inline PDF.
     */
    public function __invoke(Request $request, BuildOrderPickList $build, OrderPickListDocument $document, TenantContext $tenant): Response
    {
        $data = $request->validate([
            'order_ids' => ['required', 'array', 'min:1', 'max:'.BuildOrderPickList::MAX_ORDERS],
            'order_ids.*' => ['required', 'uuid'],
            'store_id' => ['sometimes', 'nullable', 'uuid'],
            'mark_processing' => ['sometimes', 'boolean'],
            'format' => ['sometimes', Rule::in(['json', 'pdf'])],
        ]);
        $mark = (bool) ($data['mark_processing'] ?? false);
        if ($mark && ! $request->user()->can('web_orders.manage')) {
            throw new AuthorizationException;
        }
        $organizationId = $tenant->requireOrganization();
        $pickList = $build($organizationId, array_map('strtolower', $data['order_ids']), isset($data['store_id']) ? strtolower($data['store_id']) : null, $mark, (string) $request->user()->getAuthIdentifier(), OrderAccess::branches($request));

        if (($data['format'] ?? null) === 'pdf') {
            return response($document->render($organizationId, $pickList), 200, [
                'Content-Type' => 'application/pdf',
                'Content-Disposition' => 'inline; filename="'.OrderPickListDocument::filename().'"',
                'Cache-Control' => 'no-store, private',
            ]);
        }

        return ApiResponse::success($pickList);
    }
}
