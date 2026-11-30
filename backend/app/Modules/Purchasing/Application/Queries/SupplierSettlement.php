<?php

namespace App\Modules\Purchasing\Application\Queries;

use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Purchasing\Domain\LandedCost\ChargeType;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Purchasing\Infrastructure\Models\SupplierAllocation;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;

/**
 * SC4a: what is paid and what is open, bill by bill (read side of `supplier_allocations`):
 * the bills list, a supplier's credits and advance, a receipt's payment status, the statement's
 * bill-wise section. Amounts are 2-dp strings; `days_overdue` counts organization-local days past
 * the due date of a bill still open.
 */
class SupplierSettlement
{
    public function __construct(
        private readonly SupplierBills $bills,
        private readonly TenantContext $tenant,
        private readonly OrganizationDate $dates,
        private readonly SupplierDirectory $suppliers,
    ) {}

    /**
     * The bills list, oldest due date first. `status` open (default) | paid | all; `due` all
     * (default) | overdue (past due and open) | this_week (due today … in 6 days); `branch_id`;
     * `supplier_id`. Bills of branches the user cannot reach are
     * left out; the opening balance (no branch) only shows to users of every branch without a branch filter.
     *
     * @param  array{supplier_id?: ?string, status?: ?string, due?: ?string, branch_id?: ?string}  $filters
     */
    public function billsQuery(TenantUser $user, array $filters): Builder
    {
        $today = $this->dates->today();
        $query = $this->bills->debits($this->tenant->requireOrganization(), $this->dates->timezone());
        $branches = $user->accessibleBranchIds();
        $query->when($filters['branch_id'] ?? null, fn (Builder $q, string $id) => $q->where('branch_id', $id))
            ->when($branches !== null, fn (Builder $q) => $q->whereIn('branch_id', $branches));
        $query->when($filters['supplier_id'] ?? null, fn (Builder $q, string $id) => $q->where('supplier_id', $id));
        match ($filters['status'] ?? 'open') {
            'paid' => $query->where('open', '<=', 0),
            'all' => null,
            default => $query->where('open', '>', 0),
        };
        match ($filters['due'] ?? 'all') {
            'overdue' => $query->where('open', '>', 0)->where('due_date', '<', $today),
            'this_week' => $query->whereBetween('due_date', [$today, CarbonImmutable::parse($today)->addDays(6)->toDateString()]),
            default => null,
        };

        return SupplierBills::dueOrder($query);
    }

    /**
     * Presents bill rows (from billsQuery / SupplierBills::debits) with the supplier's name.
     *
     * @param  Collection<int, object>  $rows
     * @return list<array<string, mixed>>
     */
    public function presentBills(Collection $rows): array
    {
        $names = $this->suppliers->summaries($this->tenant->requireOrganization(), $rows->pluck('supplier_id')->unique()->values()->all());
        $today = $this->dates->today();

        return $rows->map(fn (object $b) => self::bill($b, $today) + [
            'supplier' => ['id' => $b->supplier_id, 'name' => $names[$b->supplier_id]['name'] ?? null],
        ])->values()->all();
    }

    /**
     * A supplier's credits, newest first, each with its allocations, and the advance (Σ unallocated).
     * Credits of branches the user cannot reach are left out.
     *
     * @return array{supplier_id: string, advance: string, unallocated_total: string, credits: list<array<string, mixed>>}
     */
    public function credits(TenantUser $user, string $supplierId): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $timezone = $this->dates->timezone();
        $branches = $user->accessibleBranchIds();
        $credits = $this->bills->credits($organizationId, $timezone)->where('supplier_id', $supplierId)
            ->when($branches !== null, fn (Builder $q) => $q->whereIn('branch_id', $branches))
            ->orderByDesc('date')->orderByDesc('sort_at')->get();

        $allocations = SupplierAllocation::query()->where('supplier_id', $supplierId)->orderBy('created_at')->orderBy('id')->get();
        $bills = $this->bills->debits($organizationId, $timezone)->where('supplier_id', $supplierId)->get()
            ->keyBy(fn (object $b) => $b->type.':'.($b->id ?? ''));

        $advance = '0.00';
        $rows = [];
        foreach ($credits as $credit) {
            $own = $allocations->filter(fn (SupplierAllocation $a) => $a->credit_type === $credit->type && $a->credit_id === $credit->id);
            $unallocated = Decimal::round((string) $credit->unallocated, 2);
            $advance = Decimal::add($advance, $unallocated, 2);
            $rows[] = [
                'type' => $credit->type,
                'id' => $credit->id,
                'number' => $credit->number,
                'reference' => $credit->reference,
                'date' => self::day($credit->date),
                'branch_id' => $credit->branch_id,
                'amount' => Decimal::round((string) $credit->amount, 2),
                'allocated' => Decimal::round((string) $credit->allocated, 2),
                'unallocated' => $unallocated,
                'allocations' => $own->map(function (SupplierAllocation $a) use ($bills) {
                    $bill = $bills[$a->debit_type.':'.($a->debit_id ?? '')] ?? null;

                    return [
                        'id' => $a->id,
                        'debit_type' => $a->debit_type,
                        'debit_id' => $a->debit_id,
                        'number' => $bill?->number,
                        'receipt_id' => $bill?->receipt_id,
                        'date' => $bill === null ? null : self::day($bill->date),
                        'due_date' => $bill === null ? null : self::day($bill->due_date),
                        'amount' => $a->amount,
                        'allocated_on' => $a->allocated_on->toDateString(),
                    ];
                })->values()->all(),
            ];
        }

        return ['supplier_id' => $supplierId, 'advance' => $advance, 'unallocated_total' => $advance, 'credits' => $rows];
    }

    /**
     * The receipt's own bill (its payable total): paid, open, payment_status and the credits applied.
     *
     * @return array{paid: string, open: string, payment_status: string, allocations: list<array<string, mixed>>}
     */
    public function receipt(GoodsReceipt $receipt): array
    {
        $allocations = SupplierAllocation::query()->where('debit_type', 'goods_receipt')->where('debit_id', $receipt->id)
            ->orderBy('allocated_on')->orderBy('created_at')->get();
        $credits = $allocations->isEmpty() ? collect() : $this->bills->credits($this->tenant->requireOrganization(), $this->dates->timezone())
            ->where('supplier_id', $receipt->supplier_id)->get()->keyBy(fn (object $c) => $c->type.':'.($c->id ?? ''));

        $paid = Decimal::round((string) $allocations->reduce(fn (string $sum, SupplierAllocation $a) => Decimal::add($sum, $a->amount, 2), '0'), 2);
        $amount = Decimal::round($receipt->payable_total, 2);

        return [
            'paid' => $paid,
            'open' => Decimal::sub($amount, $paid, 2),
            'payment_status' => SupplierBills::status($amount, $paid),
            'allocations' => $allocations->map(function (SupplierAllocation $a) use ($credits) {
                $credit = $credits[$a->credit_type.':'.($a->credit_id ?? '')] ?? null;

                return [
                    'id' => $a->id,
                    'credit_type' => $a->credit_type,
                    'credit_id' => $a->credit_id,
                    'number' => $credit?->number,
                    'date' => $credit === null ? null : self::day($credit->date),
                    'amount' => $a->amount,
                    'allocated_on' => $a->allocated_on->toDateString(),
                ];
            })->values()->all(),
        ];
    }

    /**
     * The statement's bill-wise section: the supplier's open bills (oldest due first) and the
     * advance (unallocated credit), as of now (whole supplier, like the statement balance).
     *
     * @return array{bills: list<array<string, mixed>>, advance: string}
     */
    public function statementSection(string $supplierId): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $timezone = $this->dates->timezone();
        $today = $this->dates->today();
        $bills = SupplierBills::dueOrder($this->bills->debits($organizationId, $timezone)->where('supplier_id', $supplierId)->where('open', '>', 0))->get();
        $advance = $this->bills->credits($organizationId, $timezone)->where('supplier_id', $supplierId)->sum('unallocated');

        return [
            'bills' => $bills->map(fn (object $b) => self::bill($b, $today))->values()->all(),
            'advance' => Decimal::round((string) $advance, 2),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public static function bill(object $b, string $today): array
    {
        $amount = Decimal::round((string) $b->amount, 2);
        $paid = Decimal::round((string) $b->paid, 2);
        $open = Decimal::round((string) $b->open, 2);
        $due = self::day($b->due_date);
        $overdue = Decimal::compare($open, '0') > 0 && $due < $today
            ? (int) CarbonImmutable::parse($due)->diffInDays(CarbonImmutable::parse($today))
            : 0;

        return [
            'type' => $b->type,
            'id' => $b->id,
            'number' => $b->number,
            // A receipt charge's reference is its charge type.
            'reference' => $b->type === 'receipt_charge' ? 'Charge: '.(ChargeType::tryFrom((string) $b->reference)?->label() ?? $b->reference) : $b->reference,
            'receipt_id' => $b->receipt_id,
            'supplier_id' => $b->supplier_id,
            'branch_id' => $b->branch_id,
            'date' => self::day($b->date),
            'due_date' => $due,
            'days_overdue' => $overdue,
            'amount' => $amount,
            'paid' => $paid,
            'open' => $open,
            'status' => SupplierBills::status($amount, $paid),
        ];
    }

    private static function day(mixed $value): string
    {
        return substr((string) $value, 0, 10);
    }
}
