<?php

namespace App\Modules\Sales\Application\Services;

use App\Modules\Sales\Domain\ReturnStatus;
use App\Modules\Sales\Domain\SaleStatus;
use App\Modules\Sales\Infrastructure\Models\CustomerPayment;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Sales\Infrastructure\Models\SaleReturn;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * CT1: what customers owe past its pay-by date. A return lowers the due of its own invoice;
 * payments settle the oldest debt first: the opening balance, then credit sales without a
 * pay-by date (sold before CT1), then the others by pay-by date. A debt is overdue the day
 * after its pay-by date; the opening balance and undated sales never are.
 * CT3: online orders on credit count like credit sales from their delivery (CustomerDebts).
 *
 * One rule in SQL for the customer list (a figure per row) and for single customers (the till,
 * reminders), so they cannot disagree.
 */
class CustomerOverdue
{
    public function __construct(
        private readonly SalesContext $context,
        private readonly CustomerDebts $debts,
    ) {}

    /**
     * Scalar subqueries correlated on a query of `customers`: `overdue` (the amount) and
     * `pay_by` (the earliest pay-by date not settled yet, past or coming).
     *
     * @return array{overdue: Builder, pay_by: Builder}
     */
    public function columns(): array
    {
        $today = $this->context->today();
        $paid = CustomerPayment::query()->notVoided()->whereColumn('customer_payments.customer_id', 'customers.id')
            ->selectRaw('coalesce(sum(customer_payments.amount), 0)')->toBase();
        // What payments leave after the opening balance (an advance counts as paid).
        $left = '('.$paid->toSql().') - customers.opening_balance';

        $overdue = $this->open()->selectRaw(
            'greatest(0, coalesce(sum(o.net) filter (where o.due_date < ?), 0)'
            ." - greatest(0, {$left} - coalesce(sum(o.net) filter (where o.due_date is null), 0)))",
            [$today, ...$paid->getBindings()],
        );
        $running = $this->open()->selectRaw('o.due_date, sum(o.net) over (order by o.due_date nulls first, o.sold_at, o.id) as running');
        $payBy = DB::query()->fromSub($running, 'q')
            ->whereNotNull('q.due_date')
            ->whereRaw("q.running > greatest(0, {$left})", $paid->getBindings())
            ->selectRaw('min(q.due_date)');

        return ['overdue' => $overdue, 'pay_by' => $payBy];
    }

    /**
     * @param  list<string>  $customerIds
     * @return array<string, array{overdue: string, pay_by: ?string}> keyed by customer id
     */
    public function of(array $customerIds): array
    {
        if ($customerIds === []) {
            return [];
        }
        ['overdue' => $overdue, 'pay_by' => $payBy] = $this->columns();

        return DB::table('customers')
            ->where('customers.organization_id', $this->context->organizationId())
            ->whereIn('customers.id', $customerIds)
            ->select('customers.id')->selectSub($overdue, 'overdue')->selectSub($payBy, 'pay_by')
            ->get()
            ->mapWithKeys(fn (object $row) => [$row->id => [
                'overdue' => Decimal::round((string) $row->overdue, 2),
                'pay_by' => $row->pay_by === null ? null : substr((string) $row->pay_by, 0, 10),
            ]])
            ->all();
    }

    /** The customer's completed credit sales (CT3: and other debts) still (partly) due: id, sold_at, due_date, net. */
    private function open(): Builder
    {
        $credited = SaleReturn::query()->whereColumn('sale_returns.sale_id', 'sales.id')
            ->where('sale_returns.status', ReturnStatus::Completed->value)
            ->selectRaw('coalesce(sum(sale_returns.credited_total), 0)')->toBase();
        $sales = Sale::query()->whereColumn('sales.customer_id', 'customers.id')
            ->where('sales.status', SaleStatus::Completed->value)
            ->where('sales.due_total', '>', 0)
            ->select(['sales.id', 'sales.sold_at', 'sales.due_date'])
            ->selectRaw('sales.due_total - ('.$credited->toSql().') as net', $credited->getBindings())
            ->toBase();
        foreach ($this->debts->ofOuterCustomer() as $debts) {
            $sales->unionAll($debts->select(['d.id', 'd.at', 'd.due_date', 'd.net']));
        }

        return DB::query()->fromSub($sales, 'o')->where('o.net', '>', 0);
    }
}
