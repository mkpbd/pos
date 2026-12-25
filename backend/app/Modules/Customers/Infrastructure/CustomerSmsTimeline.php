<?php

namespace App\Modules\Customers\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerTimelineSource;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Sms\Application\Contracts\SmsHistory;
use Carbon\CarbonImmutable;

/**
 * CU1b: the text messages sent to the customer's phone (receipts, order updates, due
 * reminders, messages) on the timeline, for users who may see the SMS log.
 */
class CustomerSmsTimeline implements CustomerTimelineSource
{
    public function __construct(private readonly SmsHistory $history) {}

    public function permissions(): array
    {
        return ['sms.view'];
    }

    public function events(Customer $customer, ?CarbonImmutable $before, int $limit, ?array $branchIds): array
    {
        if ($customer->phone === null) {
            return [];
        }

        return array_map(fn (array $m) => [
            'type' => 'sms', 'at' => $m['at'], 'id' => $m['id'], 'kind' => $m['purpose'], 'status' => $m['status'], 'text' => $m['body'],
        ], $this->history->toPhone($customer->phone, $before, $limit));
    }
}
