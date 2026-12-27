<?php

namespace App\Modules\Customers\Presentation\Http\Controllers;

use App\Modules\Customers\Application\Actions\MergeCustomers;
use App\Modules\Customers\Application\Queries\CustomerDuplicates;
use App\Modules\Customers\Application\Queries\CustomerList;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Customers\Presentation\Http\Resources\CustomerResource;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * CU1c: find duplicate customers and merge them. All with customers.manage.
 */
class CustomerMergeController
{
    /**
     * Probable duplicates
     *
     * Customers sharing a mobile number or an e-mail address (their own or their online
     * account's), newest first, paginated: `[{matches: [{type: phone|email, value}], size,
     * customers: [list rows, ≤ 10]}]`. `customer_id`: only the groups of that customer.
     */
    public function duplicates(Request $request, CustomerDuplicates $duplicates, CustomerList $list, TenantContext $tenant): JsonResponse
    {
        $data = $request->validate(['customer_id' => ['sometimes', 'uuid']]);
        $page = $duplicates->groups($tenant->requireOrganization(), ListQuery::perPage($request), $data['customer_id'] ?? null);
        $ids = array_values(array_unique(array_merge([], ...array_map(fn (object $g) => $g->ids, $page->items()))));
        $customers = $ids === [] ? collect() : $list->withFigures(['ids' => $ids])->get()->keyBy('id');
        $credit = CustomerResource::storeCreditBalances($customers);

        return ApiResponse::paginated($page, fn (object $g) => new JsonResource([
            'matches' => $g->matches,
            'size' => $g->size,
            'customers' => collect($g->ids)->map(fn (string $id) => $customers->get($id))->filter()
                ->map(fn (Customer $c) => (new CustomerResource($c))->withStoreCredit($credit[$c->id] ?? null)->withFigures())->values(),
        ]));
    }

    /**
     * What a merge would move
     *
     * `from`: the duplicate. → `{into, from, moves: [{table, count}]}` (both as GET
     * /customers/{id}; `moves` largest first, without zeros). 404 for another organization's
     * customer; CUSTOMER_MERGED, CUSTOMER_ARCHIVED, CUSTOMER_MERGE_SAME as the merge itself.
     */
    public function preview(Request $request, Customer $customer, MergeCustomers $merge, CustomerList $list): JsonResponse
    {
        $from = $this->duplicate($request);
        MergeCustomers::assertDifferent($customer, $from->id);
        MergeCustomers::assertCanMerge($from);
        $rows = $list->withFigures(['ids' => [$customer->id, $from->id]])->get()->keyBy('id');
        $present = fn (string $id) => (new CustomerResource($rows[$id]))->withOnlineAccount()->withFigures();

        return ApiResponse::success(['into' => $present($customer->id), 'from' => $present($from->id), 'moves' => $merge->preview($from)]);
    }

    /**
     * Merge a duplicate into this customer
     *
     * `{from}`: the duplicate. Its sales, payments, orders, points, credit, chats and notes move
     * here, opening balances are added together, blank details are filled; the duplicate is
     * archived for good. Cannot be undone. → the kept customer. Sent twice → CUSTOMER_MERGED.
     */
    public function store(Request $request, Customer $customer, MergeCustomers $merge, CustomerList $list): JsonResponse
    {
        $merge($customer, $this->duplicate($request)->id);
        $row = $list->withFigures(['ids' => [$customer->id]])->firstOrFail();

        return ApiResponse::success((new CustomerResource($row))->withOnlineAccount()->withFigures());
    }

    /** The duplicate named in `from`, archived ones too (they get a clear error). */
    private function duplicate(Request $request): Customer
    {
        $data = $request->validate(['from' => ['required', 'uuid']]);

        return Customer::withTrashed()->findOrFail($data['from']);
    }
}
