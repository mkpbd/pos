<?php

namespace App\Modules\Purchasing\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Inventory\Application\Contracts\SerialRegister;
use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Application\Services\StockLineRules;
use App\Modules\Inventory\Application\Services\StoreAccess;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\SerialStatus;
use App\Modules\Inventory\Domain\StockChange;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Purchasing\Application\Services\PurchasingContext;
use App\Modules\Purchasing\Application\Services\SupplierAllocator;
use App\Modules\Purchasing\Domain\GoodsReceiptStatus;
use App\Modules\Purchasing\Domain\PurchaseTotals;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceiptLine;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseReturn;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseReturnLine;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Returns goods to the supplier against the receipt they came on. Each line is limited to
 * what is still returnable on its receipt line (quantity + free units − returned, locked while
 * checked), is priced and leaves stock at the line's effective unit cost (after discount and
 * free units, ST2a) and reduces the amount owed to the supplier. SC4b: the return that takes a
 * line's last units is valued at what is left of the line, so a full return exactly reverses it.
 *
 * ST2a: `direct()` returns goods without a receipt (e.g. bought before the system was used):
 * stock leaves at the current average cost and the supplier's credit is the given unit cost,
 * else that average cost; tax at the product's rate.
 *
 * ST2d: lines of serial-tracked variants name one serial per unit returned; they leave the
 * serial register as returned_to_supplier (SerialRegister::issue, so they must be in stock at
 * the store). A receipt-based return may only name serials that came on that receipt line.
 */
class PostPurchaseReturn
{
    public function __construct(
        private readonly PurchasingContext $context,
        private readonly ProductDirectory $products,
        private readonly StoreAccess $storeAccess,
        private readonly StockLineRules $lineRules,
        private readonly StockLedger $ledger,
        private readonly SequenceGenerator $sequences,
        private readonly AuditTrail $audit,
        private readonly SerialRegister $serialRegister,
        // ACC1: the journal is posted after commit.
        private readonly JournalPoster $journals,
        // SC4a: the return's credit is applied to bills.
        private readonly SupplierAllocator $allocator,
    ) {}

    /**
     * @param  array{reason: string, notes?: ?string, lines: list<array{goods_receipt_line_id: string, quantity: string}>}  $data
     */
    public function __invoke(TenantUser $actor, GoodsReceipt $receipt, array $data): PurchaseReturn
    {
        if (! $actor->canAccessBranch($receipt->branch_id)) {
            throw new NotFoundHttpException;
        }
        // SC5: nothing of a receipt awaiting inspection is in stock yet.
        if ($receipt->status !== GoodsReceiptStatus::Posted) {
            throw new BusinessRuleViolation('RECEIPT_AWAITING_INSPECTION', "Goods receipt {$receipt->number} is awaiting inspection.");
        }
        $organizationId = $this->context->organizationId();
        $requested = array_values($data['lines']);

        return DB::transaction(function () use ($actor, $organizationId, $receipt, $data, $requested) {
            $receiptLines = GoodsReceiptLine::query()
                ->where('goods_receipt_id', $receipt->id)
                ->whereKey(array_column($requested, 'goods_receipt_line_id'))
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');
            $variants = $this->products->variants($organizationId, $receiptLines->pluck('variant_id')->all());

            $errors = [];
            $returning = [];
            foreach ($requested as $i => $line) {
                $receiptLine = $receiptLines[$line['goods_receipt_line_id']] ?? null;
                if ($receiptLine === null) {
                    $errors["lines.{$i}.goods_receipt_line_id"] = ['This line is not on the receipt.'];

                    continue;
                }
                $returning[$receiptLine->id] = Decimal::add($returning[$receiptLine->id] ?? '0', $line['quantity'], 3);
                // SC5: only accepted (and free) units came into stock.
                $returnable = Decimal::sub(Decimal::add($receiptLine->accepted_quantity, $receiptLine->bonus_quantity, 3), $receiptLine->returned_quantity, 3);
                if (Decimal::compare($returning[$receiptLine->id], $returnable) > 0) {
                    $errors["lines.{$i}.quantity"] = [__('Only :returnable can still be returned.', ['returnable' => $returnable])];
                }
                if (! ($variants[$receiptLine->variant_id]['allow_decimal'] ?? false) && ! Decimal::isWhole($line['quantity'])) {
                    $errors["lines.{$i}.quantity"] = ['This product is returned in whole units.'];
                }
            }
            if ($errors !== []) {
                throw ValidationException::withMessages($errors);
            }
            $serials = $this->receiptSerials($requested, $receiptLines->all(), $variants);

            $priced = array_map(fn (array $l) => [
                'quantity' => $l['quantity'],
                'unit_cost' => $receiptLines[$l['goods_receipt_line_id']]->effective_unit_cost,
                'tax_rate' => $receiptLines[$l['goods_receipt_line_id']]->tax_rate,
            ], $requested);
            $totals = $this->closeLines(PurchaseTotals::calculate($priced, $receipt->currency), $requested, $receiptLines->all(), $receipt->currency);

            $return = PurchaseReturn::query()->create([
                'organization_id' => $organizationId,
                'number' => $this->sequences->next($organizationId, 'purchase_return', 'PRN-'),
                'supplier_id' => $receipt->supplier_id,
                'branch_id' => $receipt->branch_id,
                'store_id' => $receipt->store_id,
                'goods_receipt_id' => $receipt->id,
                'reason' => $data['reason'],
                'notes' => $data['notes'] ?? null,
                'currency' => $receipt->currency,
                'subtotal' => $totals['subtotal'],
                'tax_total' => $totals['tax_total'],
                'total' => $totals['total'],
                'created_by' => $actor->getAuthIdentifier(),
            ]);

            $changes = [];
            foreach ($requested as $i => $line) {
                $receiptLine = $receiptLines[$line['goods_receipt_line_id']];
                $return->lines()->create([
                    'organization_id' => $organizationId,
                    'goods_receipt_line_id' => $receiptLine->id,
                    'variant_id' => $receiptLine->variant_id,
                    'batch_id' => $receiptLine->batch_id,
                    'quantity' => Decimal::round($line['quantity'], 3),
                    'unit_cost' => $receiptLine->effective_unit_cost,
                    'tax_rate' => $receiptLine->tax_rate,
                    ...$totals['lines'][$i],
                    'serials' => $serials[$i] ?? null,
                ]);
                $changes[] = new StockChange($receipt->store_id, $receiptLine->variant_id, $receiptLine->batch_id, MovementType::PurchaseReturn, $line['quantity'], $receiptLine->effective_unit_cost);
            }

            foreach ($returning as $lineId => $quantity) {
                $receiptLine = $receiptLines[$lineId];
                $receiptLine->returned_quantity = Decimal::add($receiptLine->returned_quantity, $quantity, 3);
                $receiptLine->save();
            }

            $reference = new StockReference('purchase_return', $return->id, $return->number);
            $this->issueSerials($receipt->store_id, array_map(fn (array $l) => $receiptLines[$l['goods_receipt_line_id']]->variant_id, $requested), $serials, $reference);
            $this->ledger->post($changes, $reference);

            $this->audit->record('purchase_return.posted', $return, new: [
                'number' => $return->number,
                'goods_receipt_id' => $receipt->id,
                'total' => $return->total,
                'reason' => $return->reason,
            ]);

            $this->journals->queue('purchase_return', $return->id);

            // SC4a: the credit settles its receipt first, then the oldest bills due.
            SupplierAllocator::lock($return->supplier_id);
            $this->allocator->applyOldestFirst($return->supplier_id, 'purchase_return', $return->id, $return->total, $this->allocator->today(),
                $actor->getAuthIdentifier(), 'purchase_return', ['type' => 'goods_receipt', 'id' => $receipt->id]);

            return $return;
        });
    }

    /**
     * ST2a: a return without a goods receipt. The stock leaves first (locked by the ledger, at
     * the average cost); a line without `unit_cost` is credited at the cost the ledger used.
     *
     * @param  array{supplier_id: string, store_id: string, reason: string, notes?: ?string, lines: list<array{variant_id: string, quantity: string, batch_id?: ?string, unit_cost?: ?string}>}  $data
     */
    public function direct(TenantUser $actor, array $data): PurchaseReturn
    {
        $organizationId = $this->context->organizationId();
        $this->context->requireActiveSupplier($data['supplier_id']);
        $store = $this->storeAccess->require($actor, $data['store_id']);
        $lines = array_values($data['lines']);
        $variants = $this->lineRules->validate($organizationId, $lines, 'out');
        $serials = $this->lineRules->serials($lines, $variants);
        $currency = $this->context->currency();

        return DB::transaction(function () use ($actor, $organizationId, $store, $data, $lines, $variants, $serials, $currency) {
            $return = new PurchaseReturn([
                'organization_id' => $organizationId,
                'number' => $this->sequences->next($organizationId, 'purchase_return', 'PRN-'),
                'supplier_id' => $data['supplier_id'],
                'branch_id' => $store['branch_id'],
                'store_id' => $store['id'],
                'goods_receipt_id' => null,
                'reason' => $data['reason'],
                'notes' => $data['notes'] ?? null,
                'currency' => $currency,
                'created_by' => $actor->getAuthIdentifier(),
            ]);
            $return->setAttribute($return->getKeyName(), $return->newUniqueId());

            $reference = new StockReference('purchase_return', $return->id, $return->number);
            $this->issueSerials($store['id'], array_column($lines, 'variant_id'), $serials, $reference);
            $moved = $this->ledger->post(array_map(
                fn (array $l) => new StockChange($store['id'], $l['variant_id'], $l['batch_id'] ?? null, MovementType::PurchaseReturn, $l['quantity']),
                $lines,
            ), $reference);

            $priced = [];
            foreach ($lines as $i => $line) {
                $priced[] = [
                    'variant_id' => $line['variant_id'],
                    'batch_id' => $line['batch_id'] ?? null,
                    'quantity' => Decimal::round($line['quantity'], 3),
                    'unit_cost' => Decimal::round((string) ($line['unit_cost'] ?? $moved[$i]['unit_cost'] ?? '0'), 4),
                    'tax_rate' => Decimal::round((string) ($variants[$line['variant_id']]['tax_rate'] ?? '0'), 4),
                ];
            }
            $totals = PurchaseTotals::calculate($priced, $currency);

            $return->fill(['subtotal' => $totals['subtotal'], 'tax_total' => $totals['tax_total'], 'total' => $totals['total']])->save();
            foreach ($priced as $i => $line) {
                $return->lines()->create(['organization_id' => $organizationId, 'goods_receipt_line_id' => null, ...$line, ...$totals['lines'][$i], 'serials' => $serials[$i] ?? null]);
            }

            $this->audit->record('purchase_return.posted', $return, new: [
                'number' => $return->number,
                'goods_receipt_id' => null,
                'supplier_id' => $return->supplier_id,
                'total' => $return->total,
                'reason' => $return->reason,
            ]);

            $this->journals->queue('purchase_return', $return->id);

            // SC4a: the credit settles the oldest bills due.
            SupplierAllocator::lock($return->supplier_id);
            $this->allocator->applyOldestFirst($return->supplier_id, 'purchase_return', $return->id, $return->total, $this->allocator->today(),
                $actor->getAuthIdentifier(), 'purchase_return');

            return $return;
        });
    }

    /**
     * SC4b: a return that takes the last units of a receipt line is valued at what is left of
     * the line (its subtotal and VAT minus the earlier returns), so returning everything exactly
     * reverses the receipt line — also when the effective unit cost (after the line and bill
     * discounts and free units) is rounded. Applies to lines named once in the return.
     *
     * @param  array{lines: list<array{line_subtotal: string, line_tax: string, line_total: string}>, subtotal: string, tax_total: string, total: string}  $totals
     * @param  list<array<string, mixed>>  $requested
     * @param  array<string, GoodsReceiptLine>  $receiptLines
     * @return array{lines: list<array{line_subtotal: string, line_tax: string, line_total: string}>, subtotal: string, tax_total: string, total: string}
     */
    private function closeLines(array $totals, array $requested, array $receiptLines, string $currency): array
    {
        $named = array_count_values(array_column($requested, 'goods_receipt_line_id'));
        $closing = [];
        foreach ($requested as $i => $line) {
            $receiptLine = $receiptLines[$line['goods_receipt_line_id']];
            $after = Decimal::add($receiptLine->returned_quantity, $line['quantity'], 3);
            if ($named[$receiptLine->id] === 1 && Decimal::compare($after, Decimal::add($receiptLine->accepted_quantity, $receiptLine->bonus_quantity, 3)) === 0) {
                $closing[$i] = $receiptLine;
            }
        }
        if ($closing === []) {
            return $totals;
        }

        $earlier = PurchaseReturnLine::query()->whereIn('goods_receipt_line_id', array_map(fn (GoodsReceiptLine $l) => $l->id, $closing))
            ->groupBy('goods_receipt_line_id')
            ->selectRaw('goods_receipt_line_id, SUM(line_subtotal) as subtotal, SUM(line_tax) as tax')->get()->keyBy('goods_receipt_line_id');
        foreach ($closing as $i => $receiptLine) {
            $subtotal = Money::of($receiptLine->line_subtotal, $currency)->minus(Money::of((string) ($earlier[$receiptLine->id]->subtotal ?? '0'), $currency));
            $tax = Money::of($receiptLine->line_tax, $currency)->minus(Money::of((string) ($earlier[$receiptLine->id]->tax ?? '0'), $currency));
            $totals['lines'][$i] = ['line_subtotal' => $subtotal->amount(), 'line_tax' => $tax->amount(), 'line_total' => $subtotal->plus($tax)->amount()];
        }
        $subtotal = Money::zero($currency);
        $tax = Money::zero($currency);
        foreach ($totals['lines'] as $line) {
            $subtotal = $subtotal->plus(Money::of($line['line_subtotal'], $currency));
            $tax = $tax->plus(Money::of($line['line_tax'], $currency));
        }

        return ['lines' => $totals['lines'], 'subtotal' => $subtotal->amount(), 'tax_total' => $tax->amount(), 'total' => $subtotal->plus($tax)->amount()];
    }

    /**
     * ST2d: the serials of the requested lines of serial-tracked variants (by line index),
     * checked against the serials the receipt line brought in. Receipt lines posted before the
     * register (no serials recorded) are not checked here; the register's legacy rule applies.
     *
     * @param  list<array<string, mixed>>  $requested
     * @param  array<string, GoodsReceiptLine>  $receiptLines
     * @param  array<string, array<string, mixed>>  $variants
     * @return array<int, list<string>>
     */
    private function receiptSerials(array $requested, array $receiptLines, array $variants): array
    {
        $serials = $this->lineRules->serials(array_map(fn (array $l) => [
            'variant_id' => $receiptLines[$l['goods_receipt_line_id']]->variant_id,
            'quantity' => (string) $l['quantity'],
            'serials' => $l['serials'] ?? null,
        ], $requested), $variants);
        $errors = [];
        foreach ($serials as $i => $given) {
            $received = $receiptLines[$requested[$i]['goods_receipt_line_id']]->serials;
            if ($received === null) {
                continue;
            }
            $byKey = [];
            foreach ($received as $serial) {
                $byKey[mb_strtolower($serial)] = $serial;
            }
            $unknown = array_values(array_filter($given, fn (string $s) => ! isset($byKey[mb_strtolower($s)])));
            if ($unknown !== []) {
                $errors["lines.{$i}.serials"] = [__('Not received on this line: :serials.', ['serials' => implode(', ', $unknown)])];

                continue;
            }
            // The receipt's spelling.
            $serials[$i] = array_map(fn (string $s) => $byKey[mb_strtolower($s)], $given);
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $serials;
    }

    /**
     * ST2d: the returned serials leave the register before the stock leaves (as the register
     * requires), one call per variant.
     *
     * @param  array<int, string>  $variantIds  per line
     * @param  array<int, list<string>>  $serials  by line index
     */
    private function issueSerials(string $storeId, array $variantIds, array $serials, StockReference $reference): void
    {
        $byVariant = [];
        foreach ($serials as $i => $given) {
            $byVariant[$variantIds[$i]] = [...$byVariant[$variantIds[$i]] ?? [], ...$given];
        }
        foreach ($byVariant as $variantId => $given) {
            $this->serialRegister->issue($storeId, $variantId, $given, SerialStatus::ReturnedToSupplier, $reference);
        }
    }
}
