<?php

namespace App\Modules\Sales\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerTimelineSource;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Sales\Domain\ReturnStatus;
use App\Modules\Sales\Infrastructure\Models\CustomerPayment;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Sales\Infrastructure\Models\SaleReturn;
use Carbon\CarbonImmutable;

/**
 * CU1b: shop sales (completed or cancelled), completed returns and payments received on a
 * customer's timeline — the documents of the viewer's branches only, like the statement.
 */
class SalesCustomerTimeline implements CustomerTimelineSource
{
    public function permissions(): array
    {
        return ['sales.view', 'payments.view'];
    }

    public function events(Customer $customer, ?CarbonImmutable $before, int $limit, ?array $branchIds): array
    {
        $branches = fn ($q) => $q->when($branchIds !== null, fn ($q) => $q->whereIn('branch_id', $branchIds));

        $sales = Sale::query()->where('customer_id', $customer->id)->tap($branches)
            ->when($before, fn ($q) => $q->where('sold_at', '<=', $before))
            ->orderByDesc('sold_at')->limit($limit)->get()
            ->map(fn (Sale $s) => [
                'type' => 'sale', 'at' => $s->sold_at, 'id' => $s->id, 'number' => $s->number,
                'amount' => (string) $s->total, 'due' => (string) $s->due_total, 'currency' => $s->currency,
                'status' => $s->status->value, 'actor_id' => $s->created_by,
            ]);

        $at = 'coalesce(decided_at, requested_at)';
        $returns = SaleReturn::query()->where('customer_id', $customer->id)->where('status', ReturnStatus::Completed)->tap($branches)
            ->when($before, fn ($q) => $q->whereRaw("{$at} <= ?", [$before]))
            ->orderByRaw("{$at} desc")->limit($limit)->get()
            ->map(fn (SaleReturn $r) => [
                'type' => 'sale_return', 'at' => $r->decided_at ?? $r->requested_at, 'id' => $r->id, 'number' => $r->number,
                'amount' => (string) $r->total, 'currency' => $r->currency, 'status' => $r->status->value,
                'actor_id' => $r->decided_by ?? $r->requested_by,
            ]);

        $payments = CustomerPayment::query()->where('customer_id', $customer->id)->tap($branches)
            ->when($before, fn ($q) => $q->where('created_at', '<=', $before))
            ->orderByDesc('created_at')->limit($limit)->get()
            ->map(fn (CustomerPayment $p) => [
                'type' => 'payment', 'at' => $p->created_at, 'id' => $p->id, 'number' => $p->number,
                'amount' => (string) $p->amount, 'currency' => $p->currency, 'kind' => $p->method,
                'text' => $p->reference, 'status' => $p->voided_at === null ? null : 'voided', 'actor_id' => $p->created_by,
            ]);

        return [...$sales->all(), ...$returns->all(), ...$payments->all()];
    }
}
