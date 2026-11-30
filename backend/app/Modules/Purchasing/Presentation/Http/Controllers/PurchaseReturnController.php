<?php

namespace App\Modules\Purchasing\Presentation\Http\Controllers;

use App\Modules\Purchasing\Application\Actions\EmailPurchaseReturn;
use App\Modules\Purchasing\Infrastructure\Documents\PurchaseReturnDocument;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseReturn;
use App\Modules\Purchasing\Presentation\Http\Support\PurchasingPresenter;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Purchase return documents: the debit note (SC4b).
 */
class PurchaseReturnController
{
    public function __construct(private readonly PurchasingPresenter $presenter) {}

    /**
     * The purchase return's debit note as PDF (SC4b)
     */
    public function document(Request $request, PurchaseReturn $purchaseReturn, PurchaseReturnDocument $document, SupplierDirectory $suppliers): Response
    {
        $this->presenter->assertVisible($this->user($request), $purchaseReturn->branch_id);
        $supplier = $suppliers->contacts($purchaseReturn->organization_id, [$purchaseReturn->supplier_id])[$purchaseReturn->supplier_id];

        return response($document->render($purchaseReturn), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'inline; filename="'.PurchaseReturnDocument::filename($purchaseReturn, $supplier).'"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    /**
     * E-mail the debit note to the supplier (SC4b)
     *
     * `to` defaults to the supplier's e-mail address; `message` is added to the e-mail body.
     * Queues the e-mail with the PDF attached and records `emailed_at` / `emailed_to`.
     */
    public function email(Request $request, PurchaseReturn $purchaseReturn, EmailPurchaseReturn $email): JsonResponse
    {
        $this->presenter->assertVisible($this->user($request), $purchaseReturn->branch_id);
        $data = $request->validate([
            'to' => ['nullable', 'string', 'email', 'max:255'],
            'message' => ['nullable', 'string', 'max:2000'],
        ]);
        $sent = $email->send($purchaseReturn, $data['to'] ?? null, $data['message'] ?? null);

        return ApiResponse::success(['emailed_at' => $sent->emailed_at?->toIso8601String(), 'emailed_to' => $sent->emailed_to]);
    }

    private function user(Request $request): TenantUser
    {
        /** @var TenantUser */
        return $request->user();
    }
}
