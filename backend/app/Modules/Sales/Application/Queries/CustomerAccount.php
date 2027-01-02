<?php

namespace App\Modules\Sales\Application\Queries;

use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\Sales\Application\Services\CustomerDebts;
use App\Modules\Sales\Application\Services\SalesContext;
use App\Modules\Sales\Domain\ReturnStatus;
use App\Modules\Sales\Domain\SaleStatus;
use App\Modules\Sales\Infrastructure\Models\CustomerPayment;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Sales\Infrastructure\Models\SaleReturn;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Customer statement: every document that changed what the customer owes, with a running
 * balance. Positive = the customer owes us. Same arithmetic as CustomerCredit:
 * invoices (+total, −paid at the till), cancellations (−due), returns (−total, +refunded),
 * payments (−amount), CT2: voided payments (+amount, on the day of the void). CT3: and the
 * documents of other modules (CustomerDebtSource: online orders on credit, their returns).
 *
 * AC0: `$branchIds` (the viewer's branches; null = every branch) limits the statement to the
 * documents of those branches. The customer's own opening balance belongs to no branch, so a
 * limited statement starts from zero and its balances are what those branches' documents add
 * up to (`branch_limited: true`) — consistent with the rows shown, never the organization's total.
 */
class CustomerAccount
{
    public function __construct(
        private readonly SalesContext $context,
        private readonly CustomerDirectory $customers,
        private readonly CustomerDebts $debts,
    ) {}

    /**
     * @param  list<string>|null  $branchIds
     * @return array{customer: array<string, mixed>, opening_balance: string, entries: list<array<string, mixed>>, closing_balance: string, branch_limited: bool}
     */
    public function statement(string $customerId, ?string $from, ?string $to, ?array $branchIds = null): array
    {
        $customer = $this->customers->find($customerId, $this->context->organizationId()) ?? throw new NotFoundHttpException;
        $balance = $branchIds === null ? Decimal::round($customer['opening_balance'], 2) : '0.00';
        $rows = [];

        foreach ($this->entries($customerId, $branchIds) as $entry) {
            if ($to !== null && $entry['date'] > $to) {
                continue;
            }
            if ($from !== null && $entry['date'] < $from) {
                $balance = Decimal::add($balance, $entry['amount'], 2); // carried into the opening balance

                continue;
            }
            $rows[] = $entry;
        }

        $opening = $balance;
        foreach ($rows as $i => $row) {
            $balance = Decimal::add($balance, $row['amount'], 2);
            $rows[$i]['balance'] = $balance;
        }

        return [
            'customer' => ['id' => $customer['id'], 'code' => $customer['code'], 'name' => $customer['name'], 'phone' => $customer['phone'], 'credit_limit' => Decimal::round($customer['credit_limit'], 2)],
            'opening_balance' => $opening,
            'entries' => $rows,
            'closing_balance' => $balance,
            'branch_limited' => $branchIds !== null,
        ];
    }

    /**
     * @param  list<string>|null  $branchIds
     * @return Collection<int, array{date: string, type: string, id: string, number: string, description: string, amount: string}>
     */
    private function entries(string $customerId, ?array $branchIds): Collection
    {
        $timezone = $this->context->organization()['timezone'] ?? config('app.timezone');
        $day = fn (Carbon $at) => $at->copy()->setTimezone($timezone)->toDateString();
        $entry = fn (Carbon $at, string $type, string $id, string $number, string $description, string $amount) => [
            'date' => $day($at), 'type' => $type, 'id' => $id, 'number' => $number, 'description' => $description, 'amount' => $amount, 'at' => $at,
        ];

        $branches = fn ($query) => $query->when($branchIds !== null, fn ($q) => $q->whereIn('branch_id', $branchIds));
        $rows = collect();
        foreach (Sale::query()->where('customer_id', $customerId)->tap($branches)->get() as $sale) {
            $rows->push($entry($sale->sold_at, 'sale', $sale->id, $sale->number, 'Invoice', $sale->total));
            if (Decimal::compare($sale->paid_total, '0') > 0) {
                $rows->push($entry($sale->sold_at, 'sale_payment', $sale->id, $sale->number, 'Paid at the till', Decimal::negate($sale->paid_total, 2)));
            }
            if ($sale->status === SaleStatus::Cancelled && $sale->cancelled_at !== null) {
                $rows->push($entry($sale->cancelled_at, 'sale_cancellation', $sale->id, $sale->number, 'Invoice cancelled', Decimal::negate($sale->due_total, 2)));
            }
        }
        foreach (SaleReturn::query()->where('customer_id', $customerId)->where('status', ReturnStatus::Completed)->tap($branches)->get() as $return) {
            $rows->push($entry($return->decided_at ?? $return->requested_at, 'sale_return', $return->id, $return->number, 'Goods returned', Decimal::negate($return->total, 2)));
            if (Decimal::compare($return->refunded_total, '0') > 0) {
                $rows->push($entry($return->decided_at ?? $return->requested_at, 'refund', $return->id, $return->number, 'Refunded', $return->refunded_total));
            }
        }
        foreach (CustomerPayment::query()->where('customer_id', $customerId)->tap($branches)->get() as $payment) {
            $rows->push($entry($payment->created_at, 'payment', $payment->id, $payment->number, 'Payment received'.($payment->reference ? " ({$payment->reference})" : ''), Decimal::negate($payment->amount, 2)));
            if ($payment->voided_at !== null) {
                $rows->push($entry($payment->voided_at, 'payment_void', $payment->id, $payment->number, "Payment voided ({$payment->void_reason})", $payment->amount));
            }
        }
        foreach ($this->debts->sources() as $source) {
            foreach ($source->entries($customerId, $branchIds) as $e) {
                $rows->push($entry(Carbon::instance($e['at']), $e['type'], $e['id'], $e['number'], $e['description'], $e['amount']));
            }
        }

        return $rows->sortBy(fn (array $r) => $r['at']->getTimestamp())->values()
            ->map(fn (array $r) => array_diff_key($r, ['at' => true]));
    }
}
