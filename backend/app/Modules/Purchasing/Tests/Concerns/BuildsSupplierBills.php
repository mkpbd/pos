<?php

namespace App\Modules\Purchasing\Tests\Concerns;

use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

/**
 * SC4a: supplier bills and the money against them, through the API as the authenticated user
 * (non-cash money, booked to the given branch, so no register session is needed).
 */
trait BuildsSupplierBills
{
    /**
     * A one-line, untaxed goods receipt of `$amount`.
     *
     * @return array<string, mixed>
     */
    protected function bill(string $supplierId, string $storeId, string $variantId, string $amount, string $invoiceDate, ?string $dueDate = null): array
    {
        return $this->postJson('/api/v1/purchasing/receipts', array_filter([
            'supplier_id' => $supplierId, 'store_id' => $storeId, 'invoice_date' => $invoiceDate, 'due_date' => $dueDate,
            'lines' => [['variant_id' => $variantId, 'quantity' => '1', 'unit_cost' => $amount, 'tax_rate' => '0']],
        ], fn ($v) => $v !== null))->assertCreated()->json('data');
    }

    /**
     * @param  array<string, mixed>  $extra
     */
    protected function pay(string $supplierId, string $branchId, string $amount, string $paidOn, array $extra = []): TestResponse
    {
        return $this->postJson('/api/v1/purchasing/payments', $extra + [
            'supplier_id' => $supplierId, 'branch_id' => $branchId, 'amount' => $amount, 'method' => 'bank_transfer', 'paid_on' => $paidOn,
        ], ['Idempotency-Key' => (string) Str::uuid()]);
    }

    protected function supplierRefund(string $supplierId, string $branchId, string $amount, string $receivedOn): TestResponse
    {
        return $this->postJson('/api/v1/purchasing/supplier-refunds', [
            'supplier_id' => $supplierId, 'branch_id' => $branchId, 'amount' => $amount, 'method' => 'bank_transfer', 'received_on' => $receivedOn,
        ], ['Idempotency-Key' => (string) Str::uuid()]);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    protected function applyCredit(string $supplierId, array $data): TestResponse
    {
        return $this->postJson("/api/v1/purchasing/suppliers/{$supplierId}/allocations", $data, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    /**
     * Bills of the list, keyed by number (status=all unless given).
     *
     * @param  array<string, string>  $query
     * @return array<string, array<string, mixed>>
     */
    protected function bills(array $query = []): array
    {
        return collect($this->getJson('/api/v1/purchasing/supplier-bills?'.http_build_query($query + ['status' => 'all', 'per_page' => 100]))->assertOk()->json('data'))
            ->keyBy('number')->all();
    }
}
