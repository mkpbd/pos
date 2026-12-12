<?php

namespace App\Modules\Layaways\Presentation\Http\Support;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\Layaways\Domain\LayawayStatus;
use App\Modules\Layaways\Infrastructure\Models\Layaway;
use App\Modules\Layaways\Infrastructure\Models\LayawayLine;
use App\Modules\Layaways\Infrastructure\Models\LayawayPayment;
use App\Modules\Sales\Domain\PaymentMethod;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\MobileWallet;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * LAY1: layaway documents as the API returns them.
 */
class LayawayPresenter
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly CustomerDirectory $customers,
        private readonly BranchDirectory $branches,
        private readonly UserDirectory $users,
    ) {}

    /**
     * @param  Collection<int, Layaway>  $layaways
     * @return list<array<string, mixed>>
     */
    public function summaries(Collection $layaways, string $today): array
    {
        $org = $this->tenant->requireOrganization();
        $customers = $this->customers->summaries($org, $layaways->pluck('customer_id')->unique()->values()->all());
        $stores = $this->branches->storeSummaries($org, $layaways->pluck('store_id')->unique()->values()->all());
        $sales = Sale::query()->whereIn('id', $layaways->pluck('completed_sale_id')->filter()->values()->all())->pluck('number', 'id');

        return $layaways->map(fn (Layaway $l) => $this->summary($l, $customers, $stores, $sales->all(), $today))->values()->all();
    }

    /**
     * @return array<string, mixed>
     */
    public function document(Layaway $layaway, string $today): array
    {
        $org = $this->tenant->requireOrganization();
        $customers = $this->customers->summaries($org, [$layaway->customer_id]);
        $stores = $this->branches->storeSummaries($org, [$layaway->store_id]);
        $sales = $layaway->completed_sale_id === null ? [] : Sale::query()->whereKey($layaway->completed_sale_id)->pluck('number', 'id')->all();
        $payments = $layaway->payments;
        $users = $this->users->names($org, array_values(array_unique(array_filter([$layaway->created_by, $layaway->cancelled_by, ...$payments->pluck('created_by')->all()]))));

        return $this->summary($layaway, $customers, $stores, $sales, $today) + [
            'subtotal' => $layaway->subtotal,
            'item_discount_total' => $layaway->item_discount_total,
            'invoice_discount_total' => $layaway->invoice_discount_total,
            'tax_total' => $layaway->tax_total,
            'tax_mode' => $layaway->tax_mode,
            'notes' => $layaway->notes,
            'created_by' => $layaway->created_by === null ? null : ['id' => $layaway->created_by, 'name' => $users[$layaway->created_by] ?? null],
            'lines' => $layaway->lines->map(fn (LayawayLine $line) => [
                'id' => $line->id,
                'variant_id' => $line->variant_id,
                'product_name' => $line->product_name,
                'variant_name' => $line->variant_name,
                'sku' => $line->sku,
                'unit_code' => $line->unit_code,
                'quantity' => $line->quantity,
                'unit_price' => $line->unit_price,
                'price_source' => $line->price_source,
                'discount_amount' => $line->discount_amount,
                'tax_rate' => $line->tax_rate,
                'tax_amount' => $line->tax_amount,
                'line_total' => $line->line_total,
            ])->values()->all(),
            'payments' => $payments->map(fn (LayawayPayment $p) => [
                'id' => $p->id,
                'kind' => $p->kind,
                'method' => $p->method,
                'method_label' => $p->method === null ? null : PaymentMethod::from($p->method)->label(),
                'wallet' => $p->wallet,
                'wallet_label' => $p->wallet === null ? null : MobileWallet::tryFrom($p->wallet)?->label(),
                'amount' => $p->amount,
                'reference' => $p->reference,
                'created_by' => $p->created_by === null ? null : ($users[$p->created_by] ?? null),
                'created_at' => $p->created_at->toIso8601String(),
            ])->values()->all(),
            'cancellation' => $layaway->cancelled_at === null ? null : [
                'at' => $layaway->cancelled_at->toIso8601String(),
                'by' => $layaway->cancelled_by === null ? null : ($users[$layaway->cancelled_by] ?? null),
                'reason' => $layaway->cancellation_reason,
                'forfeit_total' => $layaway->forfeit_total,
                'refund_total' => $layaway->refund_total,
            ],
        ];
    }

    /**
     * @param  array<string, array<string, mixed>>  $customers
     * @param  array<string, array<string, mixed>>  $stores
     * @param  array<string, string>  $sales
     * @return array<string, mixed>
     */
    private function summary(Layaway $l, array $customers, array $stores, array $sales, string $today): array
    {
        $customer = $customers[$l->customer_id] ?? null;
        $store = $stores[$l->store_id] ?? null;

        return [
            'id' => $l->id,
            'number' => $l->number,
            'status' => $l->status->value,
            'overdue' => $l->status === LayawayStatus::Open && $l->due_date->toDateString() < $today,
            'customer' => $customer === null ? null : ['id' => $customer['id'], 'code' => $customer['code'], 'name' => $customer['name'], 'phone' => $customer['phone']],
            'store' => $store === null ? null : ['id' => $store['id'], 'code' => $store['code'], 'name' => $store['name']],
            'branch' => $store === null ? ['id' => $l->branch_id, 'name' => null] : ['id' => $store['branch_id'], 'name' => $store['branch_name']],
            'currency' => $l->currency,
            'total' => $l->total,
            'deposit_total' => $l->deposit_total,
            'balance' => Decimal::sub($l->total, $l->deposit_total, 2),
            'due_date' => $l->due_date->toDateString(),
            'lines_count' => $l->lines_count ?? $l->lines->count(),
            'completed_sale' => $l->completed_sale_id === null ? null : ['id' => $l->completed_sale_id, 'number' => $sales[$l->completed_sale_id] ?? null],
            'completed_at' => $l->completed_at?->toIso8601String(),
            'cancelled_at' => $l->cancelled_at?->toIso8601String(),
            'created_at' => $l->created_at->toIso8601String(),
        ];
    }

    /** The organization's local day (ISO date) for the overdue flag. */
    public function today(?string $timezone): string
    {
        return CarbonImmutable::now(is_string($timezone) && $timezone !== '' ? $timezone : (string) config('app.timezone'))->toDateString();
    }
}
