<?php

namespace App\Modules\Customers\Presentation\Http\Controllers;

use App\Modules\Customers\Application\Actions\ArchiveCustomer;
use App\Modules\Customers\Application\Actions\SaveCustomer;
use App\Modules\Customers\Application\Actions\SendDueReminder;
use App\Modules\Customers\Application\Queries\CustomerList;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Customers\Presentation\Http\Exports\CustomersExport;
use App\Modules\Customers\Presentation\Http\Requests\SaveCustomerRequest;
use App\Modules\Customers\Presentation\Http\Resources\CustomerResource;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Symfony\Component\HttpFoundation\Response;

class CustomerController
{
    /**
     * List customers
     *
     * `search` matches code, name, phone and e-mail. Filters: `customer_group_id`, `is_active`,
     * `archived=1`, CU1: `ids[]` (≤ 500: the selected rows, for export), `joined_from` /
     * `joined_to` (Y-m-d, the organization's days), `online_account` (1 / 0), `tier` (a loyalty
     * tier, by its `min_points`) and, with `sales.view`, `due=1` (owes something),
     * `overdue=1` (CT1: owes something past its pay-by date) and `inactive_days` (30, 60, 90 or
     * 180: nothing bought since, counting from joining when never). `sort`: `name` (default),
     * `code`, `created_at` and, with `sales.view`, `due`, `overdue`, `total_spent`, `orders_count`,
     * `last_purchase_at` (`-` = descending; never-bought customers last). Rows carry
     * `has_online_account` and, with `sales.view`, `figures: {due, overdue, pay_by, total_spent, orders_count,
     * last_purchase_at}` (due = opening balance + dues from sales; spent and orders = shop +
     * online). A money filter or sort without `sales.view` → 403.
     */
    public function index(Request $request, ListExporter $exports, CustomerList $list, OrganizationDirectory $organizations, TenantContext $tenant): Response
    {
        $filters = $request->validate([
            'customer_group_id' => ['sometimes', 'uuid'],
            'is_active' => ['sometimes', 'boolean'],
            'archived' => ['sometimes', 'boolean'],
            'ids' => ['sometimes', 'array', 'max:500'],
            'ids.*' => ['uuid'],
            'joined_from' => ['sometimes', 'date_format:Y-m-d'],
            'joined_to' => ['sometimes', 'date_format:Y-m-d', 'after_or_equal:joined_from'],
            'online_account' => ['sometimes', 'boolean'],
            'tier' => ['sometimes', 'integer', 'min:0'],
            'due' => ['sometimes', 'boolean'],
            'overdue' => ['sometimes', 'boolean'],
            'inactive_days' => ['sometimes', 'integer', 'in:30,60,90,180'],
        ]);
        foreach (['is_active', 'archived', 'online_account', 'due', 'overdue'] as $flag) {
            if (array_key_exists($flag, $filters)) {
                $filters[$flag] = $request->boolean($flag);
            }
        }
        $sort = (string) $request->query('sort', 'name');
        $figureSort = in_array(ltrim($sort, '-'), CustomerList::FIGURE_SORTS, true);
        if (($figureSort || ($filters['due'] ?? false) || ($filters['overdue'] ?? false) || isset($filters['inactive_days'])) && $request->user()?->can('sales.view') !== true) {
            throw new AuthorizationException;
        }
        $filters['timezone'] = $organizations->summary($tenant->requireOrganization())['timezone'] ?? config('app.timezone');

        $search = $request->query('search');
        if (is_string($search) && preg_match('/^\+?[0-9 ()\-]+$/', $search)) {
            // Phone searches ignore formatting, like stored phones.
            $request->query->set('search', preg_replace('/[\s()\-]/', '', $search));
        }

        $query = $list->withFigures($filters);
        if ($figureSort) {
            $request->query->set('sort', 'name');
            ListQuery::apply($query, $request, sortable: ['name'], searchable: ['code', 'name', 'phone', 'email'], defaultSort: 'name');
            CustomerList::sortByFigure($query->reorder(), $sort);
        } else {
            ListQuery::apply($query, $request, sortable: ['code', 'name', 'created_at'], searchable: ['code', 'name', 'phone', 'email'], defaultSort: 'name');
            $query->orderBy('customers.id');
        }
        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, CustomersExport::class, RowSource::fromQuery($query, function (Collection $customers) {
                $balances = CustomerResource::storeCreditBalances($customers);

                return $customers->map(fn (Customer $c) => (new CustomerResource($c))->withStoreCredit($balances[$c->id] ?? null));
            }));
        }

        // POS1b: store credit balances of the page in one query (the till's customer search too).
        $page = $query->paginate(ListQuery::perPage($request));
        $balances = CustomerResource::storeCreditBalances($page->items());

        return ApiResponse::paginated($page, fn (Customer $c) => (new CustomerResource($c))->withStoreCredit($balances[$c->id] ?? null)->withFigures());
    }

    public function store(SaveCustomerRequest $request, SaveCustomer $save): JsonResponse
    {
        return ApiResponse::created((new CustomerResource($save(null, $request->validated())->load('group')))->withOnlineAccount());
    }

    /**
     * Show a customer
     *
     * Archived customers too (`archived_at`). CU1b: with the list's `has_online_account` and,
     * with `sales.view`, `figures` (due, total spent, orders, last purchase).
     */
    public function show(Customer $customer, CustomerList $list): JsonResponse
    {
        $row = $list->withFigures(['ids' => [$customer->id], 'archived' => $customer->trashed()])->firstOrFail();

        return ApiResponse::success((new CustomerResource($row))->withOnlineAccount()->withFigures());
    }

    /**
     * Send a due reminder (SMS)
     *
     * R1: `customers.manage` or `payments.collect`; 10 per minute per user. Sends the
     * `due_reminder` text now → 201 `{recipient_masked, status: queued|skipped|failed, due}`.
     * Errors: no mobile number (422 validation on `phone`), `NO_DUE`, `SMS_NOT_READY`,
     * `SMS_TEMPLATE_OFF`.
     */
    public function dueReminder(Request $request, Customer $customer, SendDueReminder $send): JsonResponse
    {
        if (! $request->user()->canAny(['customers.manage', 'payments.collect'])) {
            throw new AuthorizationException;
        }

        return ApiResponse::created($send($customer));
    }

    public function update(SaveCustomerRequest $request, Customer $customer, SaveCustomer $save): JsonResponse
    {
        return ApiResponse::success((new CustomerResource($save($customer, $request->validated())->load('group')))->withOnlineAccount());
    }

    public function destroy(Customer $customer, ArchiveCustomer $archive): JsonResponse
    {
        $archive->archive($customer);

        return ApiResponse::noContent();
    }

    public function restore(string $customerId, ArchiveCustomer $archive): JsonResponse
    {
        return ApiResponse::success((new CustomerResource($archive->restore(Customer::onlyTrashed()->findOrFail($customerId))->load('group')))->withOnlineAccount());
    }
}
