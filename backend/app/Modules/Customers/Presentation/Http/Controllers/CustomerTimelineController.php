<?php

namespace App\Modules\Customers\Presentation\Http\Controllers;

use App\Modules\Customers\Application\Queries\CustomerTimeline;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CustomerTimelineController
{
    /**
     * Customer timeline
     *
     * CU1b: everything that happened with the customer, newest first — shop sales, returns and
     * payments (sales.view or payments.view; the viewer's branches only), web orders and
     * returns (web_orders.view), points that moved on their own (loyalty.view), store credit
     * (store_credit.view), text messages (sms.view), staff notes and the day they joined.
     * `before` (an `at` or `next_before` from a page; inclusive), `limit` (1–100, default 30)
     * → `{events: [{key, type, at, id?, number?, amount?, currency?, due?, status?,
     * status_label?, kind?, points?, text?, pinned?, actor: {id, name} | null}], next_before}`
     * (null on the last page).
     */
    public function __invoke(Request $request, Customer $customer, CustomerTimeline $timeline): JsonResponse
    {
        $data = $request->validate([
            'before' => ['sometimes', 'date'],
            'limit' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);
        $user = $request->user();

        return ApiResponse::success($timeline->page(
            $customer,
            $user,
            isset($data['before']) ? CarbonImmutable::parse($data['before'])->setTimezone(config('app.timezone')) : null,
            (int) ($data['limit'] ?? 30),
            $user->accessibleBranchIds(),
        ));
    }
}
