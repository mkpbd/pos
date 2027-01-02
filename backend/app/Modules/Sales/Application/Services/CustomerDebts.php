<?php

namespace App\Modules\Sales\Application\Services;

use App\Modules\Sales\Application\Contracts\CustomerDebtSource;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Closure;
use Illuminate\Contracts\Container\Container;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * CT3: the debts of other modules (CustomerDebtSource) in the forms Sales needs them.
 */
class CustomerDebts
{
    public function __construct(private readonly Container $container) {}

    /** @return list<CustomerDebtSource> */
    public function sources(): array
    {
        return array_values([...$this->container->tagged(CustomerDebtSource::TAG)]);
    }

    /**
     * @param  list<string>  $customerIds
     * @return array<string, string> owed per customer id (customers without debts left out)
     */
    public function owed(array $customerIds): array
    {
        return $this->sums(fn (CustomerDebtSource $s) => $s->debts(), 'net', $customerIds);
    }

    /**
     * @param  list<string>  $customerIds
     * @return array<string, string> held per customer id (customers without held amounts left out)
     */
    public function held(array $customerIds): array
    {
        return $this->sums(fn (CustomerDebtSource $s) => $s->held(), 'amount', $customerIds);
    }

    /**
     * Each source's debts of the customer in the outer query of `customers`, as alias `d`.
     *
     * @return list<Builder>
     */
    public function ofOuterCustomer(): array
    {
        return array_map(fn (CustomerDebtSource $s) => DB::query()->fromSub($s->debts(), 'd')->whereColumn('d.customer_id', 'customers.id'), $this->sources());
    }

    /**
     * @param  Closure(CustomerDebtSource): Builder  $rows
     * @param  list<string>  $customerIds
     * @return array<string, string>
     */
    private function sums(Closure $rows, string $column, array $customerIds): array
    {
        $sums = [];
        foreach ($customerIds === [] ? [] : $this->sources() as $source) {
            $amounts = DB::query()->fromSub($rows($source), 'd')->whereIn('d.customer_id', $customerIds)
                ->groupBy('d.customer_id')->selectRaw("d.customer_id, sum(d.{$column}) as amount")->pluck('amount', 'customer_id');
            foreach ($amounts as $id => $amount) {
                $sums[$id] = Decimal::add($sums[$id] ?? '0', (string) $amount, 2);
            }
        }

        return $sums;
    }
}
