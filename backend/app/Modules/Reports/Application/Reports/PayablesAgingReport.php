<?php

namespace App\Modules\Reports\Application\Reports;

use App\Modules\Purchasing\Application\Queries\SupplierBills;
use App\Modules\Reports\Application\Contracts\Report;
use App\Modules\Reports\Application\ReportContext;
use App\Modules\Reports\Application\ReportResult;
use App\Modules\Reports\Domain\ReportColumn;
use App\Modules\Reports\Domain\ReportDefinition;
use App\Modules\Reports\Domain\ReportGroup;
use App\Modules\Reports\Domain\ReportParam;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * SC4a: accounts payable aged by **due date**, from the bills Purchasing's allocations leave
 * open (Purchasing `SupplierBills`, not a published contract — the read-model exception). Per
 * supplier: open amounts not due yet, 1–30, 31–60, 61–90 and over 90 days past due; the open
 * total; the advance (credits not applied to any bill) and net = open total − advance. With
 * every branch in scope net equals the `supplier_dues` outstanding (the same documents; the
 * opening balance and payments without a branch count only then, as there). Under a branch
 * filter, a credit of one branch applied to a bill of another counts where each document is.
 *
 * `show=bills`: every open bill (supplier, document, dates, days overdue, amounts, bucket).
 */
class PayablesAgingReport implements Report
{
    public const BUCKETS = ['not_due', 'days_1_30', 'days_31_60', 'days_61_90', 'days_over_90'];

    public const SUMMARY = ['supplier', 'code', 'phone', 'not_due', 'days_1_30', 'days_31_60', 'days_61_90', 'days_over_90', 'open_total', 'advance', 'net'];

    public const BILLS = ['supplier', 'document', 'date', 'due_date', 'days_overdue', 'amount', 'paid', 'open', 'bucket'];

    private const BUCKET_LABELS = ['not_due' => 'Not due yet', 'days_1_30' => '1–30 days', 'days_31_60' => '31–60 days', 'days_61_90' => '61–90 days', 'days_over_90' => 'Over 90 days'];

    private const TYPE_LABELS = ['goods_receipt' => 'Receipt', 'receipt_charge' => 'Receipt charge', 'landed_cost_voucher' => 'Landed cost voucher', 'refund' => 'Refund', 'opening_balance' => 'Opening balance'];

    public function __construct(private readonly SupplierBills $bills) {}

    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'payables_aging',
            title: 'Payables aging',
            description: 'Open supplier bills by days past their due date, with advances (credit not applied to a bill) and the net owed — or every open bill.',
            group: ReportGroup::Purchasing,
            permission: 'reports.financial',
            params: [
                ReportParam::branch(), ReportParam::supplier(),
                ReportParam::enum('show', 'Show', ['summary' => 'Summary per supplier', 'bills' => 'Every open bill'], 'summary'),
            ],
            columns: [
                ReportColumn::text('supplier', 'Supplier'),
                ReportColumn::text('code', 'Code'),
                ReportColumn::text('phone', 'Phone'),
                ReportColumn::text('document', 'Bill'),
                ReportColumn::date('date', 'Date'),
                ReportColumn::date('due_date', 'Due date'),
                ReportColumn::number('days_overdue', 'Days overdue'),
                ReportColumn::money('amount', 'Amount'),
                ReportColumn::money('paid', 'Paid'),
                ReportColumn::money('open', 'Open'),
                ReportColumn::text('bucket', 'Age'),
                ReportColumn::money('not_due', 'Not due yet'),
                ReportColumn::money('days_1_30', '1–30 days'),
                ReportColumn::money('days_31_60', '31–60 days'),
                ReportColumn::money('days_61_90', '61–90 days'),
                ReportColumn::money('days_over_90', 'Over 90 days'),
                ReportColumn::money('open_total', 'Open total'),
                ReportColumn::money('advance', 'Advance'),
                ReportColumn::money('net', 'Net owed'),
            ],
            // Summary: biggest net first; bills: the runner keeps the oldest-due order when sorted by due date.
            defaultSort: '-net',
        );
    }

    public function run(ReportContext $context): ReportResult
    {
        $today = $context->today();
        $supplier = $context->param('supplier_id');
        $bills = $this->bills->debits($context->organizationId, $context->timezone)->where('open', '>', 0)
            ->when($supplier, fn ($q, string $id) => $q->where('supplier_id', $id));
        $context->scopeBranches($bills, 'branch_id');
        $bills = SupplierBills::dueOrder($bills)->get();
        $credits = $this->bills->credits($context->organizationId, $context->timezone)->where('unallocated', '>', 0)
            ->when($supplier, fn ($q, string $id) => $q->where('supplier_id', $id));
        $context->scopeBranches($credits, 'branch_id');
        $advances = $credits->groupBy('supplier_id')->selectRaw('supplier_id, SUM(unallocated) AS advance')->pluck('advance', 'supplier_id');

        $ids = array_values(array_unique([...$bills->pluck('supplier_id')->all(), ...$advances->keys()->all()]));
        $info = DB::table('suppliers')->where('organization_id', $context->organizationId)->whereIn('id', $ids)->get(['id', 'name', 'code', 'phone'])->keyBy('id');

        if ($context->param('show') === 'bills') {
            $rows = $bills->map(function (object $b) use ($info, $today) {
                $overdue = self::daysOverdue(substr((string) $b->due_date, 0, 10), $today);

                return [
                    'supplier_id' => $b->supplier_id,
                    'supplier' => $info[$b->supplier_id]->name ?? 'Unknown supplier',
                    'document_type' => $b->type,
                    'document_id' => $b->id,
                    'receipt_id' => $b->receipt_id,
                    'document' => $b->type === 'opening_balance' ? 'Opening balance' : self::TYPE_LABELS[$b->type].' '.$b->number,
                    'date' => substr((string) $b->date, 0, 10),
                    'due_date' => substr((string) $b->due_date, 0, 10),
                    'days_overdue' => max(0, $overdue),
                    'amount' => Decimal::round((string) $b->amount, 2),
                    'paid' => Decimal::round((string) $b->paid, 2),
                    'open' => Decimal::round((string) $b->open, 2),
                    'bucket' => self::BUCKET_LABELS[self::bucket($overdue)],
                ];
            })->all();
            $totals = ['open' => array_reduce($rows, fn (string $sum, array $r) => Decimal::add($sum, $r['open'], 2), '0.00'), 'bills' => count($rows)];

            return ReportResult::rows($rows, $totals, meta: ['as_of' => $today, 'includes_opening_balances' => $context->branchIds === null], columns: self::BILLS);
        }

        $zero = array_fill_keys([...self::BUCKETS, 'open_total', 'advance', 'net'], '0.00');
        $per = [];
        foreach ($bills as $b) {
            $open = Decimal::round((string) $b->open, 2);
            $bucket = self::bucket(self::daysOverdue(substr((string) $b->due_date, 0, 10), $today));
            $per[$b->supplier_id] ??= $zero;
            $per[$b->supplier_id][$bucket] = Decimal::add($per[$b->supplier_id][$bucket], $open, 2);
            $per[$b->supplier_id]['open_total'] = Decimal::add($per[$b->supplier_id]['open_total'], $open, 2);
        }
        foreach ($advances as $id => $advance) {
            $per[$id] ??= $zero;
            $per[$id]['advance'] = Decimal::round((string) $advance, 2);
        }

        $rows = [];
        $totals = $zero;
        foreach ($per as $id => $r) {
            $r['net'] = Decimal::sub($r['open_total'], $r['advance'], 2);
            $s = $info[$id] ?? null;
            $rows[] = ['supplier_id' => $id, 'supplier' => $s->name ?? 'Unknown supplier', 'code' => $s->code ?? null, 'phone' => $s->phone ?? null, ...$r];
            foreach ($totals as $key => $sum) {
                $totals[$key] = Decimal::add($sum, $r[$key], 2);
            }
        }

        return ReportResult::rows($rows, $totals + ['suppliers' => count($rows)], meta: ['as_of' => $today, 'includes_opening_balances' => $context->branchIds === null], columns: self::SUMMARY);
    }

    /** Days past the due date (negative or zero: not due yet). */
    private static function daysOverdue(string $due, string $today): int
    {
        return (int) CarbonImmutable::parse($due)->diffInDays(CarbonImmutable::parse($today), false);
    }

    private static function bucket(int $daysOverdue): string
    {
        return match (true) {
            $daysOverdue <= 0 => 'not_due',
            $daysOverdue <= 30 => 'days_1_30',
            $daysOverdue <= 60 => 'days_31_60',
            $daysOverdue <= 90 => 'days_61_90',
            default => 'days_over_90',
        };
    }
}
