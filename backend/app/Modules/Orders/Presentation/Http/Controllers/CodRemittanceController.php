<?php

namespace App\Modules\Orders\Presentation\Http\Controllers;

use App\Modules\Orders\Application\Actions\RecordCodRemittance;
use App\Modules\Orders\Application\Queries\CodRemittanceCandidates;
use App\Modules\Orders\Domain\RemittanceMethod;
use App\Modules\Orders\Infrastructure\Models\CodRemittance;
use App\Modules\Orders\Infrastructure\Models\CodRemittanceLine;
use App\Modules\Orders\Infrastructure\Models\Shipment;
use App\Modules\Orders\Presentation\Http\Exports\CodRemittancesExport;
use App\Modules\Orders\Presentation\Http\Support\OrderAccess;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Shipping\Application\Contracts\CourierDirectory;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;

/**
 * Couriers' cash-on-delivery remittances (E10a), `web_orders.remit`. Recording needs an
 * `Idempotency-Key`; remittances cannot be edited or deleted.
 */
class CodRemittanceController
{
    public function __construct(
        private readonly CourierDirectory $couriers,
        private readonly UserDirectory $users,
    ) {}

    /**
     * COD remittances
     *
     * Filters: `courier_id`, `date_from`/`date_to` (received date), `search` (REM number or
     * the courier's statement number). `sort`: received_at, number, created_at, gross_amount
     * (`-` = descending; default `-number`); `per_page` ≤ 100. Rows: `{id, number, courier:
     * {id, name}, reference, received_at (Y-m-d), method, method_label, currency,
     * gross_amount, fee_amount, net_amount, order_count, created_at, created_by: {id, name}}`.
     * CR1: `meta.totals` `{count, gross_amount, fee_amount, net_amount}` of every remittance
     * that matches the filters (all pages).
     */
    public function index(Request $request, ListExporter $exports): Response
    {
        $request->validate([
            'courier_id' => ['sometimes', 'uuid'],
            'date_from' => ['sometimes', 'date_format:Y-m-d'],
            'date_to' => ['sometimes', 'date_format:Y-m-d', 'after_or_equal:date_from'],
            'search' => ['sometimes', 'nullable', 'string', 'max:60'],
        ]);
        $query = OrderAccess::remittances(CodRemittance::query(), OrderAccess::branches($request))
            ->withCount('lines')
            ->when($request->query('courier_id'), fn (Builder $q, string $v) => $q->where('courier_id', $v))
            ->when($request->query('date_from'), fn (Builder $q, string $v) => $q->where('received_at', '>=', $v))
            ->when($request->query('date_to'), fn (Builder $q, string $v) => $q->where('received_at', '<=', $v));
        ListQuery::apply($query, $request, sortable: ['received_at', 'number', 'created_at', 'gross_amount'], searchable: ['number', 'reference'], defaultSort: '-number');
        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, CodRemittancesExport::class, RowSource::fromQuery($query, fn (Collection $items) => $items->map($this->rows($items->all()))));
        }
        $sums = (clone $query)->toBase()->cloneWithout(['columns', 'orders'])->cloneWithoutBindings(['select', 'order'])
            ->selectRaw('count(*) as remittances, cast(coalesce(sum(gross_amount), 0) as numeric(18, 2)) as gross, cast(coalesce(sum(fee_amount), 0) as numeric(18, 2)) as fee, cast(coalesce(sum(net_amount), 0) as numeric(18, 2)) as net')
            ->first();
        $page = $query->paginate(ListQuery::perPage($request));
        $row = $this->rows($page->items());

        return ApiResponse::paginated($page, fn (CodRemittance $r) => new JsonResource($row($r)), ['totals' => [
            'count' => (int) $sums->remittances,
            'gross_amount' => (string) $sums->gross,
            'fee_amount' => (string) $sums->fee,
            'net_amount' => (string) $sums->net,
        ]]);
    }

    /**
     * Money still with couriers (CR1)
     *
     * Per courier, the delivered cash-on-delivery orders not yet paid in the caller's
     * branches: `[{courier: {id, name}, order_count, amount (still due), oldest_delivered_at}]`,
     * largest amount first. Orders without a courier are not counted.
     */
    public function outstanding(Request $request, CodRemittanceCandidates $candidates): JsonResponse
    {
        return ApiResponse::success($candidates->outstanding(OrderAccess::branches($request)));
    }

    /**
     * A courier's unpaid COD orders (CR1)
     *
     * `courier_id` (required). Every delivered cash-on-delivery order of that courier still to
     * be paid, oldest delivery first, up to 1000: `[{id, number, placed_at, delivered_at,
     * contact_name, contact_phone, tracking_number, total, paid_total, amount (due), currency}]`;
     * `meta.total` all of them, `meta.truncated` when more than 1000.
     */
    public function candidates(Request $request, CodRemittanceCandidates $candidates): JsonResponse
    {
        $data = $request->validate(['courier_id' => ['required', 'uuid']]);
        $found = $candidates->forCourier($data['courier_id'], OrderAccess::branches($request));

        return ApiResponse::success($found['orders'], meta: ['total' => $found['total'], 'truncated' => $found['truncated']]);
    }

    /**
     * Check a courier's statement (CR1)
     *
     * `{courier_id, values: [string ≤ 80] (1–1000)}`: order numbers or tracking numbers, any
     * case; blank and repeated values are dropped. Changes nothing. →
     * `[{value, order_id, number, amount, reason}]` where `reason` is `ok` (can be in this
     * courier's remittance) or as REMITTANCE_INVALID: not_found, not_cod, already_paid,
     * not_delivered, other_courier.
     */
    public function lookup(Request $request, CodRemittanceCandidates $candidates): JsonResponse
    {
        $data = $request->validate([
            'courier_id' => ['required', 'uuid'],
            'values' => ['required', 'array', 'min:1', 'max:1000'],
            'values.*' => ['present', 'nullable', 'string', 'max:80'],
        ]);
        $values = array_values(array_map(fn ($v) => (string) $v, array_filter($data['values'], fn ($v) => $v !== null)));

        return ApiResponse::success($candidates->lookup($data['courier_id'], $values, OrderAccess::branches($request)));
    }

    /**
     * @param  list<CodRemittance>  $items
     * @return callable(CodRemittance): array<string, mixed>
     */
    private function rows(array $items): callable
    {
        $couriers = $this->couriers->summaries(array_values(array_unique(array_map(fn (CodRemittance $r) => $r->courier_id, $items))));
        $names = $items === [] ? [] : $this->users->names($items[0]->organization_id, array_values(array_filter(array_map(fn (CodRemittance $r) => $r->created_by, $items))));

        return fn (CodRemittance $r) => $this->row($r, $couriers, $names);
    }

    /**
     * COD remittance
     *
     * The row plus `note`, `expense` (`{id, number}` of the courier fee expense, or null) and
     * `lines` (`[{order_id, number, placed_at, delivered_at, contact_name, amount}]` by number).
     */
    public function show(CodRemittance $codRemittance): JsonResponse
    {
        return ApiResponse::success($this->document($codRemittance));
    }

    /**
     * Record a COD remittance
     *
     * `{courier_id, reference? (≤ 60, the courier's statement number), received_at (Y-m-d, not
     * in the future), method: bank_transfer|cash|mobile_banking, fee_amount (≥ 0, ≤ the gross),
     * order_ids: [uuid] (1–500), note? (≤ 500)}`. All or nothing: 422 `REMITTANCE_INVALID` with
     * `details.orders: [{id, number, reason: not_found|not_cod|not_delivered|already_paid|
     * other_courier}]`. Every order becomes paid (`cash_on_delivery` for its total, reference =
     * the REM number); a fee above zero is booked as an expense in "Courier fees". 201 with the
     * remittance as `GET` shows it.
     */
    public function store(Request $request, RecordCodRemittance $record, OrganizationDirectory $organizations, TenantContext $tenant): JsonResponse
    {
        $timezone = $organizations->summary($tenant->requireOrganization())['timezone'] ?? config('app.timezone');
        $data = $request->validate([
            'courier_id' => ['required', 'uuid'],
            'reference' => ['sometimes', 'nullable', 'string', 'max:60'],
            'received_at' => ['required', 'date_format:Y-m-d', 'before_or_equal:'.CarbonImmutable::now($timezone)->toDateString()],
            'method' => ['required', Rule::enum(RemittanceMethod::class)],
            'fee_amount' => ['required', 'numeric', 'min:0', 'max:99999999', 'decimal:0,2'],
            'order_ids' => ['required', 'array', 'min:1', 'max:500'],
            'order_ids.*' => ['required', 'uuid', 'distinct'],
            'note' => ['sometimes', 'nullable', 'string', 'max:500'],
        ]);
        $data['fee_amount'] = (string) $data['fee_amount'];

        $remittance = $record($data, (string) $request->user()->getAuthIdentifier(), OrderAccess::branches($request));

        return ApiResponse::created($this->document($remittance));
    }

    /**
     * @return array<string, mixed>
     */
    private function document(CodRemittance $remittance): array
    {
        $remittance->loadCount('lines');
        $couriers = $this->couriers->summaries([$remittance->courier_id]);
        $names = $this->users->names($remittance->organization_id, array_values(array_filter([$remittance->created_by])));
        $lines = CodRemittanceLine::query()->where('remittance_id', $remittance->id)->with('order')->get()
            ->sortBy(fn (CodRemittanceLine $l) => $l->order_number)->values();
        // CR1: each order's tracking number.
        $tracking = Shipment::query()->whereIn('order_id', $lines->pluck('order_id')->filter()->all())->pluck('tracking_number', 'order_id');
        $expense = $remittance->expense_id === null ? null : ['id' => $remittance->expense_id, 'number' => $remittance->expense_number];

        return $this->row($remittance, $couriers, $names) + [
            'note' => $remittance->note,
            'expense' => $expense,
            'lines' => $lines->map(fn (CodRemittanceLine $l) => [
                // WD1: a deleted order keeps its number on the line; the rest is gone.
                'order_id' => $l->order_id,
                'number' => $l->order_number,
                'placed_at' => $l->order?->placed_at->toIso8601String(),
                'delivered_at' => $l->order?->delivered_at?->toIso8601String(),
                'contact_name' => $l->order?->contact_name,
                'contact_phone' => $l->order?->contact_phone,
                'tracking_number' => $l->order_id === null ? null : ($tracking[$l->order_id] ?? null),
                'amount' => (string) $l->amount,
            ])->all(),
        ];
    }

    /**
     * @param  array<string, array{name: string}>  $couriers
     * @param  array<string, string>  $names
     * @return array<string, mixed>
     */
    private function row(CodRemittance $r, array $couriers, array $names): array
    {
        return [
            'id' => $r->id,
            'number' => $r->number,
            'courier' => ['id' => $r->courier_id, 'name' => $couriers[$r->courier_id]['name'] ?? null],
            'reference' => $r->reference,
            'received_at' => $r->received_at->toDateString(),
            'method' => $r->method->value,
            'method_label' => $r->method->label(),
            'currency' => $r->currency,
            'gross_amount' => (string) $r->gross_amount,
            'fee_amount' => (string) $r->fee_amount,
            'net_amount' => (string) $r->net_amount,
            'order_count' => (int) $r->getAttribute('lines_count'),
            'created_at' => $r->created_at->toIso8601String(),
            'created_by' => $r->created_by === null ? null : ['id' => $r->created_by, 'name' => $names[$r->created_by] ?? null],
        ];
    }
}
