<?php

namespace App\Modules\Sales\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Inventory\Application\Contracts\SerialRegister;
use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\SerialStatus;
use App\Modules\Inventory\Domain\StockChange;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\Payments\Application\Contracts\PaymentLedger;
use App\Modules\Payments\Domain\LedgerEntry;
use App\Modules\Payments\Domain\PaymentDirection;
use App\Modules\Payments\Domain\PaymentMethod as LedgerMethod;
use App\Modules\Payments\Domain\PaymentSource;
use App\Modules\Sales\Application\Contracts\LoyaltyProgram;
use App\Modules\Sales\Application\Services\CustomerCredit;
use App\Modules\Sales\Application\Services\IssuedCreditNotes;
use App\Modules\Sales\Application\Services\ReturnPlanner;
use App\Modules\Sales\Application\Services\StoredValueTenders;
use App\Modules\Sales\Domain\PaymentMethod;
use App\Modules\Sales\Domain\ReturnStatus;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Sales\Infrastructure\Models\SaleLineSerial;
use App\Modules\Sales\Infrastructure\Models\SaleLineStock;
use App\Modules\Sales\Infrastructure\Models\SaleReturn;
use App\Modules\Sales\Infrastructure\Models\SaleReturnLine;
use App\Modules\Sales\Infrastructure\Models\SaleReturnLineStock;
use App\Modules\Sales\Infrastructure\Models\SaleReturnRefund;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\MobileWallet;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use LogicException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Critical workflow #10 (second half): approves and posts a pending return in one transaction.
 *
 *  - Restocked lines go back to the exact batches they were sold from, at the cost they left
 *    with (written-off lines bring no stock back). ST2d: restocked serials are in stock again
 *    in the serial register; written-off ones are recorded as returned, then written off.
 *  - The total is first credited against what the customer still owes on the invoice; the
 *    rest is refunded with the methods given (they must add up to it). Card, mobile and
 *    points refunds are limited to what was paid that way; cash leaves the approver's drawer.
 *  - Loyalty points earned on the returned share are taken back.
 */
class CompleteSaleReturn
{
    public function __construct(
        private readonly ReturnPlanner $planner,
        private readonly CustomerCredit $credit,
        private readonly StockLedger $stock,
        private readonly PaymentLedger $payments,
        private readonly LoyaltyProgram $loyalty,
        private readonly AuditTrail $audit,
        // POS1b: refunds to store credit / as a credit note (its code is shown once).
        private readonly StoredValueTenders $storedValue,
        private readonly IssuedCreditNotes $creditNotes,
        // ST2d: returned serials go back into the serial register.
        private readonly SerialRegister $serials,
        // ACC1: the journal is posted after commit.
        private readonly JournalPoster $journals,
    ) {}

    /**
     * POS1c: `$exchange` (ExchangeItems only, never from clients) is the exchange's new sale:
     * min(refund due, its total) is refunded as `exchange` naming the sale's number, and
     * `$refunds` must add up to the rest.
     *
     * @param  list<array{method: string, amount: string|int|float, reference?: ?string, wallet?: ?string}>  $refunds
     * @param  ?array{total: string, sale_number: string}  $exchange
     */
    public function __invoke(TenantUser $actor, SaleReturn $return, array $refunds, ?array $exchange = null): SaleReturn
    {
        if (! $actor->canAccessBranch($return->branch_id)) {
            throw new NotFoundHttpException;
        }

        return DB::transaction(function () use ($actor, $return, $refunds, $exchange) {
            // Same lock order as RequestSaleReturn: the sale first, then the return.
            /** @var Sale $sale */
            $sale = Sale::query()->whereKey($return->sale_id)->lockForUpdate()->firstOrFail();
            /** @var SaleReturn $locked */
            $locked = SaleReturn::query()->whereKey($return->id)->lockForUpdate()->firstOrFail();
            if ($locked->status !== ReturnStatus::Pending) {
                throw new BusinessRuleViolation('RETURN_ALREADY_DECIDED', "{$locked->number} is already {$locked->status->value}.");
            }
            if ($sale->customer_id !== null) {
                $this->credit->lock($sale->customer_id);
            }

            $settlement = $this->planner->settlement($sale, $locked->total);
            $applied = $exchange === null ? null : self::exchangeApplied($settlement['refund_due'], $exchange['total'], $sale->currency);
            $refundLines = $this->refunds($refunds, $settlement, $sale->currency, $applied, $exchange['sale_number'] ?? null);
            $lines = $locked->lines()->get();

            $this->restock($sale, $locked, $lines);
            $now = now();
            $reference = new StockReference('sale_return', $locked->id, $locked->number);
            foreach ($lines->filter(fn (SaleReturnLine $l) => ! empty($l->serials)) as $line) {
                SaleLineSerial::query()
                    ->where('sale_line_id', $line->sale_line_id)
                    ->whereNull('released_at')
                    ->whereIn(DB::raw('lower(serial)'), array_map(mb_strtolower(...), $line->serials))
                    ->update(['released_at' => $now]);
                // ST2d: back in stock at the store; a written-off line's serials are then written off.
                $this->serials->returnFromCustomer($sale->store_id, $line->variant_id, $line->serials, $reference);
                if (! $line->restock) {
                    $this->serials->issue($sale->store_id, $line->variant_id, $line->serials, SerialStatus::WrittenOff, $reference);
                }
            }

            $this->payments->record($actor, $locked->branch_id, array_values(array_map(
                fn (array $r) => new LedgerEntry(PaymentDirection::Out, LedgerMethod::from($r['method']->value), $r['amount'], $sale->customer_id, $r['reference'], wallet: $r['wallet'] ?? null),
                // Points, store credit, gift cards (POS1b) and exchanges (POS1c) are value, not money.
                array_filter($refundLines, fn (array $r) => $r['method']->isLedgerMoney()),
            )), new PaymentSource('sale_return', $locked->id, $locked->number));
            // POS1b: refunds to store credit and as a new credit note (after the drawer: same lock order as checkout).
            $stored = $this->storedValue->refund($refundLines, $sale->customer_id, $sale->currency, $locked->id, $locked->number, (string) $actor->getAuthIdentifier());
            $refundLines = $stored['refunds'];
            if ($stored['credit_note'] !== null) {
                $this->creditNotes->put($locked->id, $stored['credit_note']);
            }
            foreach ($refundLines as $refund) {
                SaleReturnRefund::query()->create([
                    'organization_id' => $locked->organization_id,
                    'sale_return_id' => $locked->id,
                    'method' => $refund['method'],
                    'wallet' => $refund['wallet'] ?? null,
                    'amount' => $refund['amount'],
                    'reference' => $refund['reference'],
                    'created_by' => $actor->getAuthIdentifier(),
                    'created_at' => $now,
                ]);
            }

            $locked->update([
                'status' => ReturnStatus::Completed,
                'credited_total' => $settlement['credit'],
                'refunded_total' => $settlement['refund_due'],
                'decided_by' => $actor->getAuthIdentifier(),
                'decided_at' => $now,
            ]);

            if ($sale->customer_id !== null) {
                $returned = (string) SaleReturn::query()->where('sale_id', $sale->id)->where('status', ReturnStatus::Completed)->sum('total');
                $pointsRefunded = array_reduce(
                    array_filter($refundLines, fn (array $r) => $r['method'] === PaymentMethod::LoyaltyPoints),
                    fn (string $sum, array $r) => Decimal::add($sum, $r['amount'], 2),
                    '0.00',
                );
                $share = Decimal::isZero($sale->total) ? '1' : Decimal::div(Decimal::round($returned, 2), $sale->total, 6);
                $this->loyalty->reverseReturn($sale->customer_id, $sale->id, $locked->id, $locked->number, $share, $pointsRefunded);
            }

            $this->audit->record('sale_return.completed', $locked, old: ['status' => ReturnStatus::Pending->value], new: [
                'status' => ReturnStatus::Completed->value,
                'number' => $locked->number,
                'sale' => $sale->number,
                'total' => $locked->total,
                'credited_total' => $locked->credited_total,
                'refunded_total' => $locked->refunded_total,
                'refunds' => array_map(fn (array $r) => ['method' => $r['method']->value, 'amount' => $r['amount']], $refundLines),
            ]);

            $this->journals->queue('sale_return', $locked->id);

            return $locked;
        });
    }

    /**
     * Restocked lines go back to the batches they were sold from (most recent allocation
     * first), at the allocation's cost, skipping what earlier returns already put back.
     *
     * @param  iterable<SaleReturnLine>  $lines
     */
    private function restock(Sale $sale, SaleReturn $return, iterable $lines): void
    {
        $changes = [];
        $records = [];
        foreach ($lines as $line) {
            if (! $line->restock) {
                continue;
            }
            $allocations = SaleLineStock::query()->where('sale_line_id', $line->sale_line_id)->orderByDesc('id')->get();
            if ($allocations->isEmpty()) {
                continue; // services and other untracked items
            }
            $back = SaleReturnLineStock::query()->whereIn('sale_line_stock_id', $allocations->pluck('id'))
                ->groupBy('sale_line_stock_id')->selectRaw('sale_line_stock_id, SUM(quantity) as quantity')->pluck('quantity', 'sale_line_stock_id');

            $left = $line->quantity;
            foreach ($allocations as $allocation) {
                if (Decimal::compare($left, '0') <= 0) {
                    break;
                }
                $free = Decimal::sub($allocation->quantity, Decimal::round((string) ($back[$allocation->id] ?? '0'), 3), 3);
                if (Decimal::compare($free, '0') <= 0) {
                    continue;
                }
                $take = Decimal::compare($free, $left) < 0 ? $free : $left;
                $changes[] = new StockChange($sale->store_id, $line->variant_id, $allocation->batch_id, MovementType::SaleReturn, $take, $allocation->unit_cost);
                $records[] = ['line' => $line, 'allocation' => $allocation, 'quantity' => $take];
                $left = Decimal::sub($left, $take, 3);
            }
            if (Decimal::compare($left, '0') > 0) {
                throw new LogicException("Return line {$line->id} exceeds the stock its sale line took.");
            }
        }

        $this->stock->post($changes, new StockReference('sale_return', $return->id, $return->number));
        foreach ($records as $record) {
            SaleReturnLineStock::query()->create([
                'organization_id' => $return->organization_id,
                'sale_return_line_id' => $record['line']->id,
                'sale_line_stock_id' => $record['allocation']->id,
                'batch_id' => $record['allocation']->batch_id,
                'quantity' => $record['quantity'],
                'unit_cost' => $record['allocation']->unit_cost,
            ]);
        }
    }

    /**
     * @param  list<array{method: string, amount: string|int|float, reference?: ?string, wallet?: ?string}>  $refunds
     * @param  array{credit: string, refund_due: string, refundable: list<array{method: string, label: string, max: ?string}>}  $settlement
     * @param  ?string  $exchange  POS1c: the part of the refund due that pays an exchange's new sale
     * @param  ?string  $exchangeReference  POS1c: the new sale's number
     * @return list<array{method: PaymentMethod, amount: string, reference: ?string, wallet?: ?MobileWallet}>
     *
     * @throws BusinessRuleViolation REFUND_MISMATCH
     * @throws ValidationException
     */
    private function refunds(array $refunds, array $settlement, string $currency, ?string $exchange = null, ?string $exchangeReference = null): array
    {
        $limits = array_column($settlement['refundable'], 'max', 'method');
        $errors = [];
        $total = Money::zero($currency);
        $byMethod = [];
        $result = [];
        $due = Money::of($settlement['refund_due'], $currency);
        if ($exchange !== null) {
            $due = $due->minus(Money::of($exchange, $currency));
            if (! Decimal::isZero($exchange)) {
                $result[] = ['method' => PaymentMethod::Exchange, 'amount' => Money::of($exchange, $currency)->amount(), 'reference' => $exchangeReference];
            }
        }

        foreach (array_values($refunds) as $i => $refund) {
            $method = PaymentMethod::tryFrom((string) $refund['method']);
            $amount = Money::of((string) $refund['amount'], $currency);
            if ($method === null || ! array_key_exists($method->value, $limits)) {
                $errors["refunds.{$i}.method"] = [match ($method) {
                    PaymentMethod::StoreCredit => 'Only a sale with a customer can be refunded to store credit.',
                    PaymentMethod::Exchange => 'Exchanges are made at the till; refund in cash or the way it was paid.',
                    PaymentMethod::Layaway => 'Layaway deposits are not a refund method; refund in cash or the way it was paid.',
                    default => 'Nothing was paid this way on the invoice; refund in cash or the way it was paid.',
                }];

                continue;
            }
            if (! $amount->isPositive()) {
                $errors["refunds.{$i}.amount"] = ['The amount must be greater than zero.'];

                continue;
            }
            $byMethod[$method->value] = ($byMethod[$method->value] ?? Money::zero($currency))->plus($amount);
            if ($limits[$method->value] !== null && $byMethod[$method->value]->greaterThan(Money::of($limits[$method->value], $currency))) {
                $errors["refunds.{$i}.amount"] = [__('At most :amount can be refunded by :method.', ['amount' => $limits[$method->value], 'method' => __($method->label())])];
            }
            $total = $total->plus($amount);
            $result[] = ['method' => $method, 'amount' => $amount->amount(), 'reference' => filled($refund['reference'] ?? null) ? trim((string) $refund['reference']) : null, 'wallet' => MobileWallet::forMethod($method->value, $refund['wallet'] ?? null)];
        }

        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
        if (! $total->equals($due)) {
            $message = $exchange === null
                ? "Refunds must add up to {$due->amount()} ({$settlement['credit']} is credited against the customer's balance)."
                : "Refunds must add up to {$due->amount()} (the returned value left after paying the new sale).";

            throw new BusinessRuleViolation('REFUND_MISMATCH', $message, [
                'refund_due' => $due->amount(),
                'credit' => $settlement['credit'],
                'refunds_total' => $total->amount(),
            ]);
        }

        return $result;
    }

    /**
     * POS1c: the part of a return's refund due that pays an exchange's new sale — A = min(V, T).
     */
    public static function exchangeApplied(string $refundDue, string $saleTotal, string $currency): string
    {
        $due = Money::of($refundDue, $currency);
        $total = Money::of($saleTotal, $currency);

        return ($due->greaterThan($total) ? $total : $due)->amount();
    }
}
