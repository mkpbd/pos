<?php

namespace App\Modules\Customers\Infrastructure\Directory;

use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\Customers\Infrastructure\Models\Customer;

class EloquentCustomerDirectory implements CustomerDirectory
{
    public function find(string $customerId, string $organizationId): ?array
    {
        $customer = Customer::query()->withoutGlobalScope('organization')->withTrashed()
            ->where('organization_id', $organizationId)
            ->with(['group' => fn ($q) => $q->withoutGlobalScope('organization')])
            ->find($customerId);

        return $customer === null ? null : [
            'id' => $customer->id,
            'code' => $customer->code,
            'name' => $customer->name,
            'phone' => $customer->phone,
            'is_active' => $customer->is_active,
            'archived' => $customer->trashed(),
            'merged' => $customer->merged_into_id !== null,
            'credit_limit' => $customer->creditLimit(),
            'credit_days' => $customer->creditDays(),
            'opening_balance' => $customer->opening_balance,
            'group_discount_percent' => $customer->group?->discount_percent ?? '0.00',
            // ST2c: wholesale group members pay the variant's wholesale price at the till.
            'price_level' => $customer->group?->price_level ?? 'retail',
        ];
    }

    public function summaries(string $organizationId, array $customerIds): array
    {
        if ($customerIds === []) {
            return [];
        }

        return Customer::query()->withoutGlobalScope('organization')->withTrashed()
            ->where('organization_id', $organizationId)
            ->whereKey(array_values(array_unique($customerIds)))
            ->get(['id', 'code', 'name', 'phone', 'email', 'is_active', 'deleted_at'])
            ->mapWithKeys(fn (Customer $c) => [$c->id => ['id' => $c->id, 'code' => $c->code, 'name' => $c->name, 'phone' => $c->phone, 'email' => $c->email,
                'is_active' => (bool) $c->is_active, 'archived' => $c->trashed()]])
            ->all();
    }

    public function invoiceDetails(string $organizationId, string $customerId): ?array
    {
        $customer = Customer::query()->withoutGlobalScope('organization')->withTrashed()
            ->where('organization_id', $organizationId)
            ->find($customerId, ['id', 'name', 'tax_number', 'address']);
        $blankToNull = fn (?string $value) => ($value = trim((string) $value)) === '' ? null : $value;

        return $customer === null ? null : [
            'name' => $customer->name,
            'tax_number' => $blankToNull($customer->tax_number),
            'address' => $blankToNull($customer->address),
        ];
    }

    public function openingBalances(string $organizationId, array $customerIds): array
    {
        if ($customerIds === []) {
            return [];
        }

        return Customer::query()->withoutGlobalScope('organization')->withTrashed()
            ->where('organization_id', $organizationId)
            ->whereKey(array_values(array_unique($customerIds)))
            ->pluck('opening_balance', 'id')
            ->map(fn ($balance) => (string) $balance)
            ->all();
    }

    public function idByPhone(string $organizationId, string $phone): ?string
    {
        return Customer::query()->withoutGlobalScope('organization')
            ->where('organization_id', $organizationId)
            ->where('phone', $phone)->value('id');
    }
}
