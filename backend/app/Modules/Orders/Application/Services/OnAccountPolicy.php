<?php

namespace App\Modules\Orders\Application\Services;

use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\OnlinePayments\Application\Contracts\CheckoutPaymentMethods;
use App\Modules\Orders\Domain\OrderPaymentMethod;
use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Sales\Application\Services\CustomerCredit;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use Carbon\CarbonInterface;

/**
 * CT3: who may buy on credit in the online store, and for how much. The store switches the
 * `on_account` payment method on; then a signed-in customer with a credit limit (their own or
 * their group's) may use it while nothing is overdue and the order fits what is left of the
 * limit — the till's rule (CustomerCredit::problem). Nobody lets an order pass the limit here.
 */
class OnAccountPolicy
{
    public function __construct(
        private readonly CheckoutPaymentMethods $payments,
        private readonly CustomerDirectory $customers,
        private readonly CustomerCredit $credit,
        private readonly OrganizationDirectory $organizations,
        private readonly TenantContext $tenant,
    ) {}

    /**
     * The payment method for this shopper, null when they cannot buy on credit at all (the
     * store has it off, a guest, or a customer without a credit limit).
     *
     * @return array<string, mixed>|null MethodConfig
     */
    public function method(?string $customerId): ?array
    {
        return $customerId === null || $this->member($customerId) === null ? null : $this->payments->onAccount();
    }

    /**
     * Adds `credit` to a checkout preview: the shopper's credit and why this total does not fit
     * it (`problem`: overdue | limit | null), or null when they cannot buy on credit. The
     * method is dropped like any unusable one when it cannot be used.
     *
     * @param  array<string, mixed>  $preview  CheckoutQuoter preview
     * @return array<string, mixed>
     */
    public function preview(array $preview, ?string $customerId): array
    {
        $member = $this->method($customerId) === null ? null : $this->member((string) $customerId);
        $credit = null;
        if ($member !== null) {
            $position = $this->credit->position($member);
            // The cash-on-delivery fee is not part of an order on account.
            $total = Decimal::sub((string) $preview['total'], (string) $preview['cod_fee'], 2);
            $credit = [...$position, 'credit_days' => $member['credit_days'], 'problem' => CustomerCredit::problem($position, $total)];
        }
        if (($preview['payment_method'] ?? null) === OrderPaymentMethod::OnAccount->value && ($credit === null || $credit['problem'] !== null)) {
            $preview['payment_method'] = null;
        }

        return $preview + ['credit' => $credit];
    }

    /**
     * What a signed-in customer sees of their credit: the position with `credit_days`, or null
     * without a credit limit and without dues.
     *
     * @return array<string, mixed>|null
     */
    public function position(string $customerId): ?array
    {
        $customer = $this->customers->find($customerId, $this->tenant->requireOrganization());
        if ($customer === null) {
            return null;
        }
        $position = $this->credit->position($customer);
        $nothing = Decimal::compare($position['credit_limit'], '0') <= 0 && Decimal::compare($position['outstanding'], '0') <= 0;

        return $nothing ? null : [...$position, 'credit_days' => $customer['credit_days']];
    }

    /**
     * Inside the placement's transaction: the customer's credit stays locked until it ends, so
     * two orders (or an order and a till) cannot both use the last of the limit.
     *
     * @return int the customer's days to pay, kept on the order
     *
     * @throws BusinessRuleViolation CREDIT_NOT_AVAILABLE, CREDIT_OVERDUE, CREDIT_LIMIT_EXCEEDED
     */
    public function authorize(?string $customerId, string $total): int
    {
        if ($customerId !== null) {
            $this->credit->lock($customerId);
        }
        // Read after the lock: the limit may have changed while waiting for it.
        $member = $customerId === null ? null : $this->member($customerId);
        if ($member === null) {
            throw new BusinessRuleViolation('CREDIT_NOT_AVAILABLE', 'Buying on account is not available for you. Please choose another payment method.');
        }
        $this->ensureFits($member, $total);

        return $member['credit_days'];
    }

    /**
     * An order on account whose total rises (EditOrder): the increase must fit too. The order's
     * old total is already held.
     *
     * @throws BusinessRuleViolation CREDIT_NOT_AVAILABLE, CREDIT_OVERDUE, CREDIT_LIMIT_EXCEEDED
     */
    public function authorizeIncrease(Order $order, string $newTotal): void
    {
        $increase = Decimal::sub($newTotal, (string) $order->total, 2);
        if (Decimal::compare($increase, '0') > 0) {
            $this->authorize($order->customer_id, $increase);
        }
    }

    /** The day an order delivered at `$at` must be paid by: the delivery day here plus the member's days. */
    public function payBy(Order $order, CarbonInterface $at): string
    {
        $timezone = $this->organizations->summary($order->organization_id)['timezone'] ?? config('app.timezone');

        return $at->toImmutable()->setTimezone($timezone)->addDays((int) $order->credit_days)->toDateString();
    }

    /**
     * How much of a refund comes off what the customer owes: as much as this order added to
     * their dues and as they still owe; the rest was paid and goes back to them. The caller
     * holds the customer's credit lock.
     */
    public function creditable(Order $order, Money $refund): Money
    {
        $customer = $this->customers->find((string) $order->customer_id, $order->organization_id);
        $owed = $customer === null ? '0' : $this->credit->outstanding($customer);
        $left = Decimal::sub((string) $order->total, (string) $order->credited_total, 2);

        return Money::of(Decimal::max('0', Decimal::min($refund->amount(), Decimal::min($left, $owed))), $order->currency);
    }

    public function lock(Order $order): void
    {
        if ($order->customer_id !== null) {
            $this->credit->lock($order->customer_id);
        }
    }

    /**
     * @param  array<string, mixed>  $member
     */
    private function ensureFits(array $member, string $due): void
    {
        $position = $this->credit->position($member);
        $problem = CustomerCredit::problem($position, $due);
        if ($problem === CustomerCredit::OVERDUE) {
            throw new BusinessRuleViolation('CREDIT_OVERDUE', "{$position['overdue']} is overdue since {$position['pay_by']}. Please pay it first, or choose another payment method.", [
                'overdue' => $position['overdue'], 'pay_by' => $position['pay_by'], 'due' => $due,
            ]);
        }
        if ($problem === CustomerCredit::LIMIT) {
            throw new BusinessRuleViolation('CREDIT_LIMIT_EXCEEDED', "Only {$position['available']} of the credit limit is left. Please choose another payment method.", [
                'credit_limit' => $position['credit_limit'], 'outstanding' => $position['outstanding'], 'held' => $position['held'],
                'available' => $position['available'], 'due' => $due,
            ]);
        }
    }

    /**
     * The customer when they may buy on credit: active, not archived, with a credit limit.
     *
     * @return array<string, mixed>|null CustomerDirectory info
     */
    private function member(string $customerId): ?array
    {
        $customer = $this->customers->find($customerId, $this->tenant->requireOrganization());

        return $customer !== null && $customer['is_active'] && ! $customer['archived'] && Decimal::compare($customer['credit_limit'], '0') > 0 ? $customer : null;
    }
}
