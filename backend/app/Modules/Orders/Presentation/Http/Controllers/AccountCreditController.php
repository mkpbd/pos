<?php

namespace App\Modules\Orders\Presentation\Http\Controllers;

use App\Modules\CustomerAccounts\Infrastructure\Models\CustomerAccount;
use App\Modules\Orders\Application\Services\OnAccountPolicy;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AccountCreditController
{
    /**
     * My credit
     *
     * CT3: what the signed-in customer owes the shop and how much they can still buy on credit:
     * `{credit: {outstanding, held (orders on account not delivered yet), credit_limit, available,
     * overdue, pay_by, credit_days} | null}` — null without a credit limit and without dues.
     */
    public function __invoke(Request $request, OnAccountPolicy $policy): JsonResponse
    {
        /** @var CustomerAccount $account */
        $account = $request->user('customer');

        return ApiResponse::success(['credit' => $policy->position($account->customer_id)])->header('Cache-Control', 'no-store');
    }
}
