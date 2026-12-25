<?php

namespace App\Modules\Customers\Presentation\Http\Controllers;

use App\Modules\Customers\Application\Actions\AssignCustomerGroup;
use App\Modules\Customers\Application\Actions\SendCustomerMessages;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** CU1: changes to the customers selected on the list. */
class CustomerBulkController
{
    /**
     * Put customers in a group
     *
     * `{customer_ids: [uuid] (1–500), customer_group_id: uuid|null}` (null = no group) →
     * `{changed}`. An id that is not one of the organization's customers → 422 and nothing
     * changes. Each changed customer is audited as `customer.updated`.
     */
    public function group(Request $request, AssignCustomerGroup $assign): JsonResponse
    {
        $data = $request->validate([
            'customer_ids' => ['required', 'array', 'min:1', 'max:500'],
            'customer_ids.*' => ['required', 'uuid'],
            'customer_group_id' => ['present', 'nullable', 'uuid'],
        ]);

        return ApiResponse::success(['changed' => $assign($data['customer_ids'], $data['customer_group_id'])]);
    }

    /**
     * Text the selected customers
     *
     * `{customer_ids: [uuid] (1–500), message: string (1–480; {name} = the customer's name)}` →
     * 201 `{queued, skipped}` (skipped: no valid mobile number, archived, or refused by the
     * gateway / monthly limit). SMS not set up → `SMS_NOT_READY`. Send with an Idempotency-Key:
     * a retry with the same key does not text anyone twice.
     */
    public function message(Request $request, SendCustomerMessages $send): JsonResponse
    {
        $data = $request->validate([
            'customer_ids' => ['required', 'array', 'min:1', 'max:500'],
            'customer_ids.*' => ['required', 'uuid'],
            'message' => ['required', 'string', 'max:480'],
        ]);

        return ApiResponse::created($send($data['customer_ids'], $data['message']));
    }
}
