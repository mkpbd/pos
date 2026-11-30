<?php

namespace App\Modules\Purchasing\Application\Queries;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Purchasing\Domain\PurchaseOrderStatus;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrder;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrderExpectedDateChange;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrderFollowUp;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

/**
 * SC5: purchase orders still expected (ordered / partly received), read model only. Dates are
 * organization-local business days (`$today` from the caller). Views by expected date:
 * - overdue: before today (at least one day late);
 * - today: today;
 * - this_week: today through the next six days;
 * - all_open: every open order, also those without an expected date.
 * Open quantities are per line max(ordered − received, 0) (bonus units not counted); the open
 * value is the line total's share of it (after discount, with VAT). The last follow-up is the
 * newest note or reminder; `next_follow_up_on` is that follow-up's next day (a newer follow-up
 * supersedes an older one's).
 */
class ExpectedDeliveries
{
    public const VIEWS = ['overdue', 'today', 'this_week', 'all_open'];

    public const LISTED = 5;

    private const NEXT_FOLLOW_UP = '(SELECT f.next_follow_up_on FROM purchase_order_follow_ups f WHERE f.purchase_order_id = purchase_orders.id ORDER BY f.created_at DESC, f.id DESC LIMIT 1)';

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly SupplierDirectory $suppliers,
        private readonly BranchDirectory $branches,
        private readonly UserDirectory $users,
    ) {}

    /**
     * Open orders of the current organization in `$view` with their open figures, by expected
     * date (none last), then number. Branch scoping is the caller's.
     *
     * @return Builder<PurchaseOrder>
     */
    public function query(string $view, string $today, ?string $supplierId = null, ?string $branchId = null): Builder
    {
        $open = 'FROM purchase_order_lines l WHERE l.purchase_order_id = purchase_orders.id AND l.received_quantity < l.quantity';

        return PurchaseOrder::query()
            ->whereIn('status', [PurchaseOrderStatus::Ordered->value, PurchaseOrderStatus::PartiallyReceived->value])
            ->when($supplierId, fn (Builder $q, string $id) => $q->where('supplier_id', $id))
            ->when($branchId, fn (Builder $q, string $id) => $q->where('branch_id', $id))
            ->when($view === 'overdue', fn (Builder $q) => $q->where('expected_date', '<', $today))
            ->when($view === 'today', fn (Builder $q) => $q->where('expected_date', $today))
            ->when($view === 'this_week', fn (Builder $q) => $q->whereBetween('expected_date', [$today, CarbonImmutable::parse($today)->addDays(6)->toDateString()]))
            ->select('purchase_orders.*')
            ->selectRaw("(SELECT COUNT(*) {$open}) AS open_lines")
            ->selectRaw("(SELECT COALESCE(SUM(l.quantity - l.received_quantity), 0) {$open}) AS open_quantity")
            ->selectRaw("(SELECT COALESCE(ROUND(SUM(l.line_total * (l.quantity - l.received_quantity) / l.quantity), 2), 0) {$open}) AS open_value")
            ->selectRaw("(SELECT COUNT(*) FROM purchase_order_follow_ups f WHERE f.purchase_order_id = purchase_orders.id AND f.kind = 'reminder') AS reminder_count")
            ->selectRaw(self::NEXT_FOLLOW_UP.' AS next_follow_up_on')
            ->orderByRaw('expected_date ASC NULLS LAST')
            ->orderBy('number');
    }

    /**
     * Open orders whose latest follow-up's next day is `$today` or earlier (not followed up since).
     *
     * @return Builder<PurchaseOrder>
     */
    public function followUpsDue(string $today): Builder
    {
        return $this->query('all_open', $today)->whereRaw(self::NEXT_FOLLOW_UP.' <= ?', [$today]);
    }

    /**
     * For the daily alert and summary: the organization's orders overdue on `$today` and those
     * with a follow-up due (every branch; narrowed per user by digest()).
     *
     * @return array{0: Collection<int, PurchaseOrder>, 1: Collection<int, PurchaseOrder>}
     */
    public function forAlert(string $organizationId, string $today): array
    {
        return $this->tenant->runAs($organizationId, fn () => [
            $this->query('overdue', $today)->get(),
            $this->followUpsDue($today)->get(),
        ]);
    }

    /**
     * List / export rows of orders from query().
     *
     * @param  Collection<int, PurchaseOrder>  $orders
     * @return list<array<string, mixed>>
     */
    public function rows(Collection $orders, string $today): array
    {
        if ($orders->isEmpty()) {
            return [];
        }
        $org = $this->tenant->requireOrganization();
        $suppliers = $this->suppliers->summaries($org, $orders->pluck('supplier_id')->unique()->values()->all());
        $branches = collect($this->branches->summaries($org, $orders->pluck('branch_id')->unique()->values()->all()))->keyBy('id');
        $last = PurchaseOrderFollowUp::query()
            ->whereIn('purchase_order_id', $orders->pluck('id')->all())
            ->selectRaw('DISTINCT ON (purchase_order_id) *')
            ->orderBy('purchase_order_id')->orderByDesc('created_at')->orderByDesc('id')
            ->get()->keyBy('purchase_order_id');
        $names = $this->users->names($org, $last->pluck('created_by')->filter()->unique()->values()->all());

        return $orders->map(function (PurchaseOrder $o) use ($suppliers, $branches, $last, $names, $today) {
            $followUp = $last[$o->id] ?? null;
            $branch = $branches[$o->branch_id] ?? null;

            return [
                'id' => $o->id,
                'number' => $o->number,
                'status' => $o->status->value,
                'order_date' => $o->order_date->toDateString(),
                'expected_date' => $o->expected_date?->toDateString(),
                'original_expected_date' => $o->original_expected_date?->toDateString(),
                'days_late' => self::daysLate($o->expected_date?->toDateString(), $today),
                'supplier' => $suppliers[$o->supplier_id] ?? null,
                'branch' => $branch === null ? null : ['id' => $branch['id'], 'code' => $branch['code'], 'name' => $branch['name']],
                'currency' => $o->currency,
                'total' => $o->total,
                'open_lines' => (int) $o->getAttribute('open_lines'),
                'open_quantity' => Decimal::round((string) $o->getAttribute('open_quantity'), 3),
                'open_value' => Decimal::round((string) $o->getAttribute('open_value'), 2),
                'last_follow_up' => $followUp === null ? null : $this->followUp($followUp, $names),
                'next_follow_up_on' => $followUp?->next_follow_up_on?->toDateString(),
                'reminder_count' => (int) $o->getAttribute('reminder_count'),
                'emailed_at' => $o->emailed_at?->toIso8601String(),
            ];
        })->values()->all();
    }

    /**
     * The purchase order detail's delivery tracking: expected date history (oldest first),
     * follow-ups (newest first) and reminders.
     *
     * @return array<string, mixed>
     */
    public function tracking(PurchaseOrder $order): array
    {
        $changes = PurchaseOrderExpectedDateChange::query()->where('purchase_order_id', $order->id)->orderBy('created_at')->orderBy('id')->get();
        $followUps = PurchaseOrderFollowUp::query()->where('purchase_order_id', $order->id)->orderByDesc('created_at')->orderByDesc('id')->get();
        $names = $this->users->names($order->organization_id, $changes->pluck('actor_user_id')->merge($followUps->pluck('created_by'))->filter()->unique()->values()->all());
        $person = fn (?string $id) => $id === null ? null : ['id' => $id, 'name' => $names[$id] ?? null];
        $reminders = $followUps->where('kind', PurchaseOrderFollowUp::REMINDER);

        return [
            'original_expected_date' => $order->original_expected_date?->toDateString(),
            'expected_date_history' => $changes->map(fn (PurchaseOrderExpectedDateChange $c) => [
                'id' => $c->id,
                'from_date' => $c->from_date?->toDateString(),
                'to_date' => $c->to_date->toDateString(),
                'reason' => $c->reason,
                'by' => $person($c->actor_user_id),
                'created_at' => $c->created_at->toIso8601String(),
            ])->values()->all(),
            'follow_ups' => $followUps->map(fn (PurchaseOrderFollowUp $f) => $this->followUp($f, $names))->values()->all(),
            'reminder_count' => $reminders->count(),
            'last_reminded_at' => $reminders->first()?->created_at->toIso8601String(),
        ];
    }

    /**
     * The "Overdue purchase orders" digest one user sees (null when nothing): orders at least a
     * day late and follow-ups due, in `$branchIds` (null = every branch), the first five of each.
     *
     * @param  Collection<int, PurchaseOrder>  $overdue  query('overdue')
     * @param  Collection<int, PurchaseOrder>  $followUpsDue  followUpsDue()
     * @param  list<string>|null  $branchIds
     * @param  array<string, string>  $supplierNames  id => name
     * @return array{overdue_count: int, most_days_late: int, follow_ups_due_count: int, items: list<array<string, mixed>>, follow_ups: list<array<string, mixed>>}|null
     */
    public function digest(Collection $overdue, Collection $followUpsDue, ?array $branchIds, string $today, array $supplierNames): ?array
    {
        $visible = fn (Collection $orders) => $orders->filter(fn (PurchaseOrder $o) => $branchIds === null || in_array($o->branch_id, $branchIds, true))->values();
        $late = $visible($overdue);
        $due = $visible($followUpsDue);
        if ($late->isEmpty() && $due->isEmpty()) {
            return null;
        }
        $item = fn (PurchaseOrder $o) => [
            'id' => $o->id,
            'number' => $o->number,
            'supplier_id' => $o->supplier_id,
            'supplier' => $supplierNames[$o->supplier_id] ?? 'Unknown supplier',
            'expected_date' => $o->expected_date?->toDateString(),
            'days_late' => self::daysLate($o->expected_date?->toDateString(), $today),
            'open_value' => Decimal::round((string) $o->getAttribute('open_value'), 2),
        ];

        return [
            'overdue_count' => $late->count(),
            'most_days_late' => (int) $late->map(fn (PurchaseOrder $o) => self::daysLate($o->expected_date?->toDateString(), $today))->max(),
            'follow_ups_due_count' => $due->count(),
            'items' => $late->take(self::LISTED)->map($item)->all(),
            'follow_ups' => $due->take(self::LISTED)->map(fn (PurchaseOrder $o) => $item($o) + ['next_follow_up_on' => substr((string) $o->getAttribute('next_follow_up_on'), 0, 10)])->all(),
        ];
    }

    public static function daysLate(?string $expected, string $today): ?int
    {
        return $expected === null ? null : max(0, (int) CarbonImmutable::parse($expected)->diffInDays(CarbonImmutable::parse($today), false));
    }

    /**
     * @param  array<string, string>  $names
     * @return array<string, mixed>
     */
    private function followUp(PurchaseOrderFollowUp $f, array $names): array
    {
        return [
            'id' => $f->id,
            'kind' => $f->kind,
            'note' => $f->note,
            'next_follow_up_on' => $f->next_follow_up_on?->toDateString(),
            'by' => $f->created_by === null ? null : ['id' => $f->created_by, 'name' => $names[$f->created_by] ?? null],
            'created_at' => $f->created_at->toIso8601String(),
        ];
    }
}
