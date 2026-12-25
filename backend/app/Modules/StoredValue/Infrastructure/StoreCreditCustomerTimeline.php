<?php

namespace App\Modules\StoredValue\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerTimelineSource;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\StoredValue\Infrastructure\Models\StoreCreditEntry;
use Carbon\CarbonImmutable;

/**
 * CU1b: store credit put in, taken out or spent, on a customer's timeline.
 */
class StoreCreditCustomerTimeline implements CustomerTimelineSource
{
    public function permissions(): array
    {
        return ['store_credit.view'];
    }

    public function events(Customer $customer, ?CarbonImmutable $before, int $limit, ?array $branchIds): array
    {
        return StoreCreditEntry::query()
            ->where('customer_id', $customer->id)
            ->when($before, fn ($q) => $q->where('created_at', '<=', $before))
            ->orderByDesc('created_at')->limit($limit)->get()
            ->map(fn (StoreCreditEntry $e) => [
                'type' => 'store_credit', 'at' => $e->created_at, 'id' => $e->id, 'kind' => $e->type,
                'amount' => (string) $e->amount, 'currency' => $e->currency,
                'number' => $e->reference_number ?? $e->receipt_number, 'text' => $e->note, 'actor_id' => $e->created_by,
            ])->all();
    }
}
