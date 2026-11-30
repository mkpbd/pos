<?php

namespace App\Modules\Inventory\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Inventory\Application\Queries\PutAwayList;
use App\Modules\Inventory\Domain\TransferStatus;
use App\Modules\Inventory\Infrastructure\Documents\PutAwayDocument;
use App\Modules\Inventory\Infrastructure\Models\StockTransfer;
use App\Modules\Inventory\Infrastructure\Models\StockTransferLine;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * SC7: the put-away list of a transfer in the destination store (received quantities once
 * received; the quantities sent while in transit).
 */
class PutAwayController
{
    /**
     * Transfer put-away list
     *
     * `{transfer: {id, number, status, store}, lines: [...]}` in the destination store's location
     * order (unassigned last, `location` null); `?format=pdf` returns the PDF. Only transfers in
     * transit or received (422 `PUT_AWAY_UNAVAILABLE` otherwise).
     */
    public function transfer(Request $request, StockTransfer $transfer, PutAwayList $list, PutAwayDocument $document, BranchDirectory $branches): Response
    {
        $request->validate(['format' => ['sometimes', 'in:json,pdf']]);
        /** @var TenantUser $user */
        $user = $request->user();
        if (! $user->canAccessBranch($transfer->from_branch_id) && ! $user->canAccessBranch($transfer->to_branch_id)) {
            throw new NotFoundHttpException;
        }
        if (! in_array($transfer->status, [TransferStatus::InTransit, TransferStatus::Received], true)) {
            throw new BusinessRuleViolation('PUT_AWAY_UNAVAILABLE', 'Only a transfer in transit or received has goods to put away.');
        }

        $lines = $list->lines($transfer->organization_id, $transfer->to_store_id, $transfer->lines()->get()->map(fn (StockTransferLine $l) => [
            'variant_id' => $l->variant_id,
            'batch_id' => $l->batch_id,
            'quantity' => $l->received_quantity ?? $l->quantity,
        ])->all());
        $store = $branches->storeSummaries($transfer->organization_id, [$transfer->to_store_id])[$transfer->to_store_id] ?? null;

        if ($request->query('format') === 'pdf') {
            $from = $branches->storeSummaries($transfer->organization_id, [$transfer->from_store_id])[$transfer->from_store_id] ?? null;

            return response($document->render($transfer->organization_id, [
                'number' => $transfer->number,
                'store' => $store === null ? '' : $store['name'].' — '.$store['branch_name'],
                'source_label' => 'Transfer from',
                'source' => $from === null ? $transfer->number : $from['name'].' — '.$from['branch_name'],
                'date' => $transfer->completed_at ?? $transfer->dispatched_at ?? $transfer->created_at,
            ], $lines), 200, [
                'Content-Type' => 'application/pdf',
                'Content-Disposition' => 'inline; filename="'.PutAwayDocument::filename($transfer->number).'"',
                'Cache-Control' => 'no-store, private',
            ]);
        }

        return ApiResponse::success([
            'transfer' => ['id' => $transfer->id, 'number' => $transfer->number, 'status' => $transfer->status->value, 'store' => $store],
            'lines' => $lines,
        ]);
    }
}
