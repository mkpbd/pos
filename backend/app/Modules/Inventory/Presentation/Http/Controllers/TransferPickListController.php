<?php

namespace App\Modules\Inventory\Presentation\Http\Controllers;

use App\Modules\Inventory\Application\Queries\TransferPickList;
use App\Modules\Inventory\Infrastructure\Documents\TransferPickListDocument;
use App\Modules\Inventory\Infrastructure\Models\StockTransfer;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class TransferPickListController
{
    /**
     * Transfer pick list (SC7)
     *
     * What to pick in the source store: `{transfer: {id, number, status, note}, from_store,
     * to_store, lines: [{location, location_label ("No location" when unassigned),
     * overflow_locations, variant_id, product_name, variant_name, sku, barcode, unit, batch:
     * {id, batch_number, expires_on}|null, quantity}]}` in the source store's walking order
     * (primary location `sort_order`, code, product name; unassigned last). Only for users of
     * the source branch (else 404). `?format=pdf`: the same as an inline PDF.
     */
    public function __invoke(Request $request, StockTransfer $transfer, TransferPickList $pickList, TransferPickListDocument $document): Response
    {
        $data = $request->validate(['format' => ['sometimes', Rule::in(['json', 'pdf'])]]);
        /** @var TenantUser $user */
        $user = $request->user();
        if (! $user->canAccessBranch($transfer->from_branch_id)) {
            throw new NotFoundHttpException;
        }
        $list = $pickList($transfer);

        if (($data['format'] ?? null) === 'pdf') {
            return response($document->render($transfer->organization_id, $list), 200, [
                'Content-Type' => 'application/pdf',
                'Content-Disposition' => 'inline; filename="'.TransferPickListDocument::filename($list).'"',
                'Cache-Control' => 'no-store, private',
            ]);
        }

        return ApiResponse::success($list);
    }
}
