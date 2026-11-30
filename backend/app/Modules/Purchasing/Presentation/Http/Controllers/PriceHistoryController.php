<?php

namespace App\Modules\Purchasing\Presentation\Http\Controllers;

use App\Modules\Purchasing\Application\Queries\SupplierPriceTrends;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * SC8 §3: supplier price history of a product (`purchases.view` + `products.view_cost`).
 */
class PriceHistoryController
{
    /**
     * Supplier price history
     *
     * A variant's price points from receipts (net of the line discount, before the bill
     * discount), quotes and catalog changes, oldest first; per supplier the last, min, max and
     * average price in the range and the change % against 90 days ago; and the cheapest current
     * (active) supplier. Filters: `supplier_id`, `from`, `to` (dates, inclusive).
     */
    public function index(Request $request, TenantContext $tenant, SupplierPriceTrends $trends): JsonResponse
    {
        $data = $request->validate([
            'variant_id' => ['required', 'uuid'],
            'supplier_id' => ['sometimes', 'nullable', 'uuid'],
            'from' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'to' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        return ApiResponse::success($trends->forVariant($tenant->requireOrganization(), $data['variant_id'], $data));
    }
}
