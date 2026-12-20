<?php

namespace App\Modules\Orders\Presentation\Http\Controllers;

use App\Modules\Orders\Application\Actions\SyncCourierShipments;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Shipping\Application\Contracts\CourierGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * SHIP1: the courier's status webhook (no staff login). The courier is in the URL and must
 * send its webhook token (shown on the courier's settings): Steadfast as `Authorization:
 * Bearer <token>`, Pathao (SHIP2) as `X-Pathao-Signature: <token>`; anything else is 401. Updates for unknown consignments and non-status messages are
 * acknowledged and ignored, so the courier does not resend them.
 */
class CourierWebhookController
{
    /**
     * Courier status webhook
     *
     * `POST /courier-webhooks/{courierId}` with the courier's payload (Steadfast:
     * `{consignment_id, invoice, status, cod_amount, updated_at}`; Pathao: `{event,
     * consignment_id, merchant_order_id, order_status, ...}`). 200 `{received: true, applied}`
     * (Pathao: 202 with its `X-Pathao-Merchant-Webhook-Integration-Secret` header); 401
     * `UNAUTHENTICATED` for a wrong or missing token.
     */
    public function __invoke(Request $request, string $courierId, CourierGateway $gateway, TenantContext $tenant, SyncCourierShipments $sync): JsonResponse
    {
        $organizationId = $gateway->webhookOrganization($courierId, [
            'authorization' => $request->header('Authorization'),
            'x-pathao-signature' => $request->header('X-Pathao-Signature'),
        ]);
        if ($organizationId === null) {
            return ApiResponse::error('UNAUTHENTICATED', 'Unknown courier or wrong webhook token.', 401);
        }

        $applied = $tenant->runAs($organizationId, function () use ($request, $courierId, $gateway, $sync) {
            $update = $gateway->webhookUpdate($courierId, $request->all());
            if ($update === null) {
                return false;
            }
            /** @var Shipment|null $shipment */
            $shipment = Shipment::query()->where('courier_id', $courierId)->where('consignment_id', $update['consignment_id'])->first();

            return $shipment !== null && $sync->apply($shipment, $update['status']);
        });

        $reply = $gateway->webhookReply($courierId);

        return ApiResponse::success(['received' => true, 'applied' => $applied], $reply['status'])->withHeaders($reply['headers']);
    }
}
