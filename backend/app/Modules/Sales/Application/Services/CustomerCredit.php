<?php

namespace App\Modules\Sales\Application\Services;

use App\Modules\Customers\Application\Contracts\CustomerDues;
use App\Modules\Sales\Domain\ReturnStatus;
use App\Modules\Sales\Domain\SaleStatus;
use App\Modules\Sales\Infrastructure\Models\CustomerPayment;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Sales\Infrastructure\Models\SaleReturn;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;

/**
 * What customers owe from sales (accounts receivable), computed from the posted documents:
 * opening balance + dues of completed sales − returns credited against them − payments received (voided ones left out).
 * CT3: plus what other modules' documents add (online orders on credit: CustomerDebts).
 */
class CustomerCredit implements CustomerDues
{
    /** CT3: why a customer's own terms do not allow more debt (problem()). */
    public const OVERDUE = 'overdue';

    public const LIMIT = 'limit';

    public function __construct(
        private readonly CustomerOverdue $overdue,
        private readonly CustomerDebts $debts,
    ) {}

    /** CT1: what each customer owes past its pay-by date, and the earliest pay-by date still open. */
    public function overdue(array $customerIds): array
    {
        return $this->overdue->of($customerIds);
    }

    /**
     * @param  array{id: string, opening_balance: string}  $customer
     */
    public function outstanding(array $customer): string
    {
        return Decimal::add($customer['opening_balance'], $this->dues([$customer['id']])[$customer['id']], 2);
    }

    /**
     * Outstanding dues per customer (opening balances not included), keyed by customer id.
     *
     * @param  list<string>  $customerIds
     * @return array<string, string>
     */
    public function dues(array $customerIds): array
    {
        if ($customerIds === []) {
            return [];
        }

        $due = Sale::query()
            ->whereIn('customer_id', $customerIds)
            ->where('status', SaleStatus::Completed)
            ->groupBy('customer_id')
            ->selectRaw('customer_id, SUM(due_total) as amount')
            ->pluck('amount', 'customer_id');
        $credited = SaleReturn::query()
            ->whereIn('customer_id', $customerIds)
            ->where('status', ReturnStatus::Completed)
            ->groupBy('customer_id')
            ->selectRaw('customer_id, SUM(credited_total) as amount')
            ->pluck('amount', 'customer_id');
        $paid = CustomerPayment::query()->notVoided()
            ->whereIn('customer_id', $customerIds)
            ->groupBy('customer_id')
            ->selectRaw('customer_id, SUM(amount) as amount')
            ->pluck('amount', 'customer_id');
        $other = $this->debts->owed($customerIds);

        $result = [];
        foreach ($customerIds as $id) {
            $owed = Decimal::sub(Decimal::round((string) ($due[$id] ?? '0'), 2), Decimal::round((string) ($credited[$id] ?? '0'), 2), 2);
            $owed = Decimal::add($owed, $other[$id] ?? '0', 2);
            $result[$id] = Decimal::sub($owed, Decimal::round((string) ($paid[$id] ?? '0'), 2), 2);
        }

        return $result;
    }

    /**
     * CT3: `held` is taken by online orders on credit that are not delivered yet: not owed, but
     * no longer available. It is read first: an order delivered in between then counts twice
     * (too little available for a moment), never not at all.
     *
     * @param  array{credit_limit: string, opening_balance: string, id: string}  $customer
     * @return array{outstanding: string, held: string, credit_limit: string, available: string, overdue: string, pay_by: ?string}
     */
    public function position(array $customer): array
    {
        $held = $this->debts->held([$customer['id']])[$customer['id']] ?? '0.00';
        $outstanding = $this->outstanding($customer);
        $available = Decimal::sub(Decimal::sub($customer['credit_limit'], $outstanding, 2), $held, 2);
        $overdue = $this->overdue->of([$customer['id']])[$customer['id']] ?? ['overdue' => '0.00', 'pay_by' => null];

        return [
            'outstanding' => $outstanding,
            'held' => $held,
            'credit_limit' => Decimal::round($customer['credit_limit'], 2),
            'available' => Decimal::isNegative($available) ? '0.00' : $available,
            ...$overdue,
        ];
    }

    /**
     * CT3: the one rule for new debt, at the till and online: nothing overdue, and what is
     * owed, held and added fits the credit limit. OVERDUE, LIMIT, or null when it may be added.
     *
     * @param  array<string, mixed>  $position  position()
     */
    public static function problem(array $position, string $due): ?string
    {
        if (Decimal::compare($position['overdue'], '0') > 0) {
            return self::OVERDUE;
        }
        $total = Decimal::add(Decimal::add($position['outstanding'], $position['held'], 2), $due, 2);

        return Decimal::compare($total, $position['credit_limit']) > 0 ? self::LIMIT : null;
    }

    /**
     * Serializes credit decisions for one customer until the transaction ends, so two tills
     * (or a till and the online store) cannot both use the last of a credit limit (and a payment and a return cannot both
     * settle the same due). SQLite serializes writers anyway.
     */
    public function lock(string $customerId): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ["customer-credit:{$customerId}"]);
        }
    }
}
