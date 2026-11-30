<?php

namespace App\Modules\Inventory\Presentation\Http\Controllers;

use App\Modules\Inventory\Presentation\Http\Exports\NearExpiryExport;
use App\Modules\Inventory\Presentation\Http\Support\InventoryPresenter;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/**
 * SC6: the near-expiry worklist — batches with stock that expire within `days` (default: the R1
 * expiry alert days, 30 when that alert is off) or have expired. Each row: product, batch,
 * expiry, days left (negative = expired, in the organization's local days), store, quantity,
 * value at cost (quantity × the stock row's average cost; null without `products.view_cost`)
 * and the last supplier (the latest goods receipt of the batch; read from Purchasing's tables
 * the way the reports do). The screen shows at most 500 rows; exports are not capped.
 */
class NearExpiryController
{
    public const LIMIT = 500;

    public function __construct(
        private readonly InventoryPresenter $presenter,
        private readonly TenantContext $tenant,
        private readonly SupplierDirectory $suppliers,
    ) {}

    /**
     * Near-expiry worklist
     *
     * Filters: `days` (0–3650), `store_id`, `supplier_id` (last supplier), `branch_id`. Soonest
     * expiry first. `meta`: days, today, count, total value (null without cost permission).
     */
    public function index(Request $request, ListExporter $exports, OrganizationDirectory $organizations, OrganizationDate $dates): Response
    {
        $request->validate([
            'days' => ['sometimes', 'integer', 'min:0', 'max:3650'],
            'branch_id' => ['sometimes', 'uuid'],
            'store_id' => ['sometimes', 'uuid'],
            'supplier_id' => ['sometimes', 'uuid'],
        ]);
        /** @var TenantUser $user */
        $user = $request->user();
        $organizationId = $this->tenant->requireOrganization();
        $alertDays = $organizations->alertSettings($organizationId)['expiry_alert_days'];
        $days = $request->has('days') ? (int) $request->query('days') : ($alertDays > 0 ? $alertDays : 30);
        $today = $dates->today();

        $lastSupplier = DB::table('goods_receipt_lines as grl')
            ->join('goods_receipts as gr', 'gr.id', '=', 'grl.goods_receipt_id')
            ->whereColumn('grl.batch_id', 'sl.batch_id')
            ->where('gr.organization_id', $organizationId)
            ->orderByDesc('gr.created_at')->orderByDesc('gr.number')
            ->limit(1)
            ->select('gr.supplier_id');
        $query = DB::table('stock_levels as sl')
            ->join('batches as b', 'b.id', '=', 'sl.batch_id')
            ->leftJoinLateral($lastSupplier, 'ls')
            ->where('sl.organization_id', $organizationId)
            ->where('sl.quantity', '>', 0)
            ->whereNotNull('b.expires_on')
            ->where('b.expires_on', '<=', CarbonImmutable::parse($today)->addDays($days)->toDateString())
            ->select(['sl.id', 'sl.store_id', 'sl.variant_id', 'sl.batch_id', 'sl.quantity', 'sl.average_cost', 'b.batch_number', 'b.expires_on', 'ls.supplier_id'])
            ->orderBy('b.expires_on')->orderBy('b.batch_number')->orderBy('sl.id');
        $this->presenter->scopeBranches($query, $user, $request->query('branch_id'), 'sl.branch_id');
        $query->when($request->query('store_id'), fn (Builder $q, string $id) => $q->where('sl.store_id', $id))
            ->when($request->query('supplier_id'), fn (Builder $q, string $id) => $q->where('ls.supplier_id', $id));

        $withCost = $user->can('products.view_cost');
        $present = fn (Collection $rows) => $this->rows($organizationId, $rows, $today, $withCost);
        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, NearExpiryExport::class, RowSource::fromQuery($query, $present));
        }

        $totals = DB::query()->fromSub((clone $query)->reorder(), 'w')
            ->selectRaw('COUNT(*) AS n, COALESCE(SUM(ROUND(w.quantity * w.average_cost, 2)), 0) AS value')->first();

        return ApiResponse::success($present($query->limit(self::LIMIT)->get()), meta: [
            'days' => $days,
            'today' => $today,
            'count' => (int) ($totals->n ?? 0),
            'total_value' => $withCost ? Decimal::round((string) ($totals->value ?? '0'), 2) : null,
        ]);
    }

    /**
     * @param  Collection<int, object>  $rows
     * @return Collection<int, array<string, mixed>>
     */
    private function rows(string $organizationId, Collection $rows, string $today, bool $withCost): Collection
    {
        $lookups = $this->presenter->lookups($rows->pluck('variant_id')->all(), $rows->pluck('store_id')->all());
        $suppliers = $this->suppliers->summaries($organizationId, $rows->pluck('supplier_id')->filter()->unique()->values()->all());
        $day = CarbonImmutable::parse($today);

        return $rows->map(function ($row) use ($lookups, $suppliers, $day, $withCost) {
            $expires = substr((string) $row->expires_on, 0, 10);
            $quantity = Decimal::round((string) $row->quantity, 3);

            return [
                'store' => $lookups['stores'][$row->store_id] ?? null,
                'variant' => InventoryPresenter::variant($lookups['variants'][$row->variant_id] ?? null),
                'batch' => ['id' => $row->batch_id, 'batch_number' => $row->batch_number, 'expires_on' => $expires],
                'days_left' => (int) $day->diffInDays(CarbonImmutable::parse($expires), false),
                'is_expired' => $expires < $day->toDateString(),
                'quantity' => $quantity,
                'unit_cost' => $withCost ? Decimal::round((string) $row->average_cost, 4) : null,
                'value' => $withCost ? Decimal::mul($quantity, (string) $row->average_cost, 2) : null,
                'supplier' => $row->supplier_id === null ? null : ($suppliers[$row->supplier_id] ?? null),
            ];
        })->values();
    }
}
