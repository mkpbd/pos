<?php

namespace App\Modules\Purchasing\Application\Queries;

use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * SC4a: the "Supplier bills due" digest — open bills overdue or due within `$daysAhead` days of
 * `$today` (organization-local), in one user's branch scope (null = every branch, which alone
 * includes the opening balance). Used by the daily alert and the owners' daily summary.
 */
class SupplierBillsDue
{
    public const LISTED = 5;

    public function __construct(private readonly SupplierBills $bills) {}

    /**
     * All open bills due by `$today + $daysAhead`, oldest due first (every branch).
     *
     * @return Collection<int, object>
     */
    public function bills(string $organizationId, string $timezone, string $today, int $daysAhead): Collection
    {
        $until = CarbonImmutable::parse($today)->addDays($daysAhead)->toDateString();

        return SupplierBills::dueOrder($this->bills->debits($organizationId, $timezone)->where('open', '>', 0)->where('due_date', '<=', $until))->get();
    }

    /**
     * The digest of `$bills` (from bills()) a user with `$branchIds` sees, or null when nothing is due.
     *
     * @param  Collection<int, object>  $bills
     * @param  list<string>|null  $branchIds
     * @param  array<string, string>  $supplierNames  id => name
     * @return array{overdue_count: int, overdue_amount: string, due_soon_count: int, due_soon_amount: string, items: list<array<string, mixed>>}|null
     */
    public function digest(Collection $bills, ?array $branchIds, string $today, array $supplierNames): ?array
    {
        $visible = $bills->filter(fn (object $b) => $branchIds === null || ($b->branch_id !== null && in_array($b->branch_id, $branchIds, true)))->values();
        if ($visible->isEmpty()) {
            return null;
        }
        $digest = ['overdue_count' => 0, 'overdue_amount' => '0.00', 'due_soon_count' => 0, 'due_soon_amount' => '0.00'];
        foreach ($visible as $b) {
            $key = substr((string) $b->due_date, 0, 10) < $today ? 'overdue' : 'due_soon';
            $digest[$key.'_count']++;
            $digest[$key.'_amount'] = Decimal::add($digest[$key.'_amount'], Decimal::round((string) $b->open, 2), 2);
        }

        return $digest + ['items' => $visible->take(self::LISTED)->map(fn (object $b) => [
            'type' => $b->type,
            'id' => $b->id,
            'receipt_id' => $b->receipt_id,
            'number' => $b->number,
            'supplier_id' => $b->supplier_id,
            'supplier' => $supplierNames[$b->supplier_id] ?? 'Unknown supplier',
            'due_date' => substr((string) $b->due_date, 0, 10),
            'open' => Decimal::round((string) $b->open, 2),
        ])->all()];
    }
}
