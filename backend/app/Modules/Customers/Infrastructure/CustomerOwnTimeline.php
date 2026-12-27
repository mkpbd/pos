<?php

namespace App\Modules\Customers\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerTimelineSource;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Customers\Infrastructure\Models\CustomerNote;
use Carbon\CarbonImmutable;

/**
 * CU1b: the customer's own events on the timeline — staff notes, the day they joined
 * and (CU1c) duplicates merged into them.
 */
class CustomerOwnTimeline implements CustomerTimelineSource
{
    public function permissions(): array
    {
        return [];
    }

    public function events(Customer $customer, ?CarbonImmutable $before, int $limit, ?array $branchIds): array
    {
        $events = CustomerNote::query()
            ->where('customer_id', $customer->id)
            ->when($before, fn ($q) => $q->where('created_at', '<=', $before))
            ->orderByDesc('created_at')->orderByDesc('id')
            ->limit($limit)
            ->get()
            ->map(fn (CustomerNote $n) => [
                'type' => 'note', 'at' => $n->created_at, 'id' => $n->id, 'text' => $n->body,
                'pinned' => $n->is_pinned, 'actor_id' => $n->created_by,
            ])->all();

        $joined = $customer->created_at;
        if ($joined !== null && ($before === null || $joined <= $before)) {
            $events[] = ['type' => 'joined', 'at' => $joined, 'id' => $customer->id, 'actor_id' => $customer->created_by];
        }

        $merged = Customer::onlyTrashed()->where('merged_into_id', $customer->id)
            ->when($before, fn ($q) => $q->where('merged_at', '<=', $before))
            ->orderByDesc('merged_at')->orderByDesc('id')->limit($limit)->get();
        foreach ($merged as $duplicate) {
            $events[] = [
                'type' => 'merged', 'at' => $duplicate->merged_at, 'id' => $duplicate->id, 'number' => $duplicate->code,
                'text' => implode(' · ', array_filter([$duplicate->name, $duplicate->phone, $duplicate->email])), 'actor_id' => $duplicate->updated_by,
            ];
        }

        return $events;
    }
}
