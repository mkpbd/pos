<?php

namespace App\Modules\Customers\Presentation\Http\Resources;

use App\Modules\Customers\Application\Contracts\CustomerOnlineAccounts;
use App\Modules\Customers\Application\Contracts\CustomerStoreCredit;
use App\Modules\Customers\Application\Services\DueReminders;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin Customer
 */
class CustomerResource extends JsonResource
{
    private bool $withOnlineAccount = false;

    private ?string $storeCredit = null;

    private bool $storeCreditLoaded = false;

    private bool $withFigures = false;

    /**
     * Include `online_account` (null without one): single-customer responses only.
     */
    public function withOnlineAccount(): static
    {
        $this->withOnlineAccount = true;

        return $this;
    }

    /**
     * POS1b: the store credit balance, loaded for a whole page at once (no N+1); without it a
     * single customer's balance is looked up.
     */
    public function withStoreCredit(?string $balance): static
    {
        $this->storeCredit = $balance;
        $this->storeCreditLoaded = true;

        return $this;
    }

    /**
     * CU1: `figures` — due, total spent, orders and last purchase — from the list's figure
     * columns (CustomerList::withFigures). Only for users with `sales.view`.
     */
    public function withFigures(): static
    {
        $this->withFigures = true;

        return $this;
    }

    /**
     * Store credit balances of a page of customers, keyed by id (one query).
     *
     * @param  iterable<Customer>  $customers
     * @return array<string, string>
     */
    public static function storeCreditBalances(iterable $customers): array
    {
        $ids = [];
        foreach ($customers as $customer) {
            $ids[] = $customer->id;
        }

        return app(CustomerStoreCredit::class)->balances($ids);
    }

    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'code' => $this->code,
            'name' => $this->name,
            'phone' => $this->phone,
            'email' => $this->email,
            'address' => $this->address,
            'tax_number' => $this->tax_number,
            'date_of_birth' => $this->date_of_birth?->toDateString(),
            'group' => $this->whenLoaded('group', fn () => $this->group ? [
                'id' => $this->group->id,
                'name' => $this->group->name,
                'discount_percent' => $this->group->discount_percent,
                'price_level' => $this->group->price_level,
                'credit_limit' => $this->group->credit_limit,
                'credit_days' => $this->group->credit_days,
            ] : null),
            // CT1: the limit that applies, and whether it is the customer's own or the group's.
            'credit_limit' => $this->resource->creditLimit(),
            'credit_limit_from' => $this->credit_limit === null ? 'group' : 'customer',
            'opening_balance' => $this->opening_balance,
            'notes' => $this->notes,
            'is_active' => $this->is_active,
            'archived_at' => $this->deleted_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
            ...($this->withOnlineAccount ? [
                // CU1c: where an archived duplicate went (null = not merged).
                'merged_into' => $this->merged_into_id === null ? null : $this->mergedInto?->only(['id', 'code', 'name']),
                'online_account' => app(CustomerOnlineAccounts::class)->forCustomer($this->id),
                // R1: WhatsApp click-to-chat with the due reminder text; null without a mobile
                // number or a due, and for users who may not send reminders.
                'whatsapp_reminder_url' => $request->user()?->canAny(['customers.manage', 'payments.collect']) === true
                    ? app(DueReminders::class)->whatsappUrl($this->resource) : null,
            ] : []),
            // POS1b: null for users without `store_credit.view`.
            'store_credit_balance' => $this->storeCreditBalance($request),
            // CU1: list rows of users with `sales.view`; has_online_account for everyone.
            ...($this->withFigures ? $this->figures($request) : []),
        ];
    }

    /** @return array<string, mixed> */
    private function figures(Request $request): array
    {
        $last = $this->resource->getAttribute('last_purchase_at');

        return [
            'has_online_account' => (bool) $this->resource->getAttribute('has_online_account'),
            ...($request->user()?->can('sales.view') === true ? ['figures' => [
                'due' => Decimal::round((string) ($this->resource->getAttribute('due') ?? '0'), 2),
                // CT1: owed past its pay-by date, and the earliest pay-by date still open.
                'overdue' => Decimal::round((string) ($this->resource->getAttribute('overdue') ?? '0'), 2),
                'pay_by' => ($payBy = $this->resource->getAttribute('pay_by')) === null ? null : substr((string) $payBy, 0, 10),
                'total_spent' => Decimal::round((string) ($this->resource->getAttribute('total_spent') ?? '0'), 2),
                'orders_count' => (int) $this->resource->getAttribute('orders_count'),
                'last_purchase_at' => $last === null ? null : CarbonImmutable::parse($last)->toIso8601String(),
            ]] : []),
        ];
    }

    private function storeCreditBalance(Request $request): ?string
    {
        if ($request->user()?->can('store_credit.view') !== true) {
            return null;
        }
        if (! $this->storeCreditLoaded) {
            return app(CustomerStoreCredit::class)->balances([$this->id])[$this->id] ?? '0.00';
        }

        return $this->storeCredit ?? '0.00';
    }
}
