<?php

namespace App\Modules\Customers\Application\Actions;

use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Customers\Infrastructure\Models\CustomerGroup;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * CU1: puts the selected customers in one group (or in none) at once. Every id must be one of
 * the organization's customers (archived ones too), else nothing changes. Each customer whose
 * group changes is audited as `customer.updated` with the old and new group.
 */
class AssignCustomerGroup
{
    public function __construct(private readonly AuditTrail $audit) {}

    /**
     * @param  list<string>  $customerIds
     * @return int how many customers changed group
     */
    public function __invoke(array $customerIds, ?string $groupId): int
    {
        $ids = array_values(array_unique($customerIds));
        if ($groupId !== null && ! CustomerGroup::query()->whereKey($groupId)->exists()) {
            throw ValidationException::withMessages(['customer_group_id' => ['This group does not exist.']]);
        }

        return DB::transaction(function () use ($ids, $groupId) {
            $customers = Customer::query()->withTrashed()->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get();
            if ($customers->count() !== count($ids)) {
                throw ValidationException::withMessages(['customer_ids' => ['Some of these customers were not found.']]);
            }

            $changed = 0;
            foreach ($customers as $customer) {
                if ($customer->customer_group_id === $groupId) {
                    continue;
                }
                $old = $customer->customer_group_id;
                $customer->customer_group_id = $groupId;
                $customer->save();
                $this->audit->record('customer.updated', $customer, ['customer_group_id' => $old], ['customer_group_id' => $groupId], ['bulk' => true]);
                $changed++;
            }

            return $changed;
        });
    }
}
