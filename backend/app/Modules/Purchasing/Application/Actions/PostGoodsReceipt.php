<?php

namespace App\Modules\Purchasing\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Inventory\Application\Actions\ResolveBatch;
use App\Modules\Inventory\Application\Contracts\SerialRegister;
use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Application\Services\StockLineRules;
use App\Modules\Inventory\Application\Services\StoreAccess;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\StockChange;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\Purchasing\Application\Services\ApprovalRules;
use App\Modules\Purchasing\Application\Services\ProcurementHistory;
use App\Modules\Purchasing\Application\Services\PurchasingContext;
use App\Modules\Purchasing\Domain\LandedCost\LandedCostAllocator;
use App\Modules\Purchasing\Domain\Procurement\ApprovalPolicy;
use App\Modules\Purchasing\Domain\PurchaseOrderStatus;
use App\Modules\Purchasing\Domain\PurchaseTotals;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrder;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrderLine;
use App\Modules\Purchasing\Infrastructure\Models\SupplierProduct;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Critical workflow #2: purchase and stock receiving.
 *
 * Posts a goods receipt (= the supplier's invoice) in one transaction: the document with
 * server-computed totals, stock in at the received unit cost (weighted average), batches,
 * and — when received against a purchase order — the order's received quantities and status.
 * Receiving more than is still open on an order line is refused.
 *
 * SC3: landed cost charges (freight, duty…) are allocated over the lines (LandedCostAllocator)
 * and the stock enters at unit cost + landed cost ÷ quantity. Charges without a charge
 * supplier are part of this invoice (`payable_total`); the others are payables on the charge
 * supplier's account (SupplierAccount).
 *
 * ST2a: lines may carry a discount % (the subtotal and the payable are discounted) and free
 * units (`bonus_quantity`, e.g. 10 + 1); both default to the order line's values. Stock comes in
 * as quantity + bonus at the effective unit cost = cost × (100 − discount %) ÷ 100 × quantity ÷
 * (quantity + bonus), rounded once to 4 dp (= the unit cost without discount or bonus), plus the
 * landed cost spread over the same units. Only `quantity` counts against the order.
 *
 * ST2d: lines of serial-tracked variants name one serial per unit (quantity + bonus); they enter
 * the serial register in stock at the store (SerialRegister::receive) and stay on the line.
 *
 * SC4b: an optional whole-bill discount (amount or %) is spread over the lines by their net
 * value (PurchaseTotals::billDiscountShares); each line's subtotal, VAT and effective unit cost
 * are after its share, so the totals, stock cost, journal, returns and reports follow. Lines
 * received against an order line keep the ordered net price and the variance %; a price above
 * the order by more than the tolerance (purchase approval settings) needs `purchases.approve`
 * and `approve_variance` (else 422 PRICE_VARIANCE); the approver is stored and audited. Direct
 * receipts above the supplier's catalog price only get `warnings`.
 */
class PostGoodsReceipt
{
    public function __construct(
        private readonly PurchasingContext $context,
        private readonly StoreAccess $storeAccess,
        private readonly StockLineRules $lineRules,
        private readonly ResolveBatch $resolveBatch,
        private readonly StockLedger $ledger,
        private readonly SequenceGenerator $sequences,
        private readonly AuditTrail $audit,
        private readonly ProcurementHistory $history,
        private readonly SerialRegister $serialRegister,
        // ACC1: the journal is posted after commit.
        private readonly JournalPoster $journals,
        // SC4b: the price tolerance and who may approve prices above it.
        private readonly ApprovalRules $approvalRules,
    ) {}

    /**
     * SC4b: information for the last posted receipt (direct receipts priced above the supplier's
     * catalog); returned with the created receipt, never a block.
     *
     * @var list<array<string, mixed>>
     */
    public array $warnings = [];

    /**
     * @param  array{supplier_id: string, store_id: string, purchase_order_id?: ?string, supplier_invoice_number?: ?string, invoice_date: string, due_date?: ?string, notes?: ?string, lines: list<array{variant_id: string, quantity: string, unit_cost: string, tax_rate?: ?string, discount_percent?: ?string, bonus_quantity?: ?string, purchase_order_line_id?: ?string, batch_number?: ?string, expires_on?: ?string, manufactured_on?: ?string}>, charges?: list<array{type: string, description?: ?string, amount: string, tax_amount?: ?string, allocation: string, charge_supplier_id?: ?string}>, bill_discount?: ?array{type: string, value: string}, approve_variance?: bool}  $data
     */
    public function __invoke(TenantUser $actor, array $data): GoodsReceipt
    {
        $organizationId = $this->context->organizationId();
        $supplier = $this->context->requireActiveSupplier($data['supplier_id']);
        $store = $this->storeAccess->require($actor, $data['store_id']);
        $lines = array_values($data['lines']);
        $variants = $this->lineRules->validate($organizationId, $lines, 'in', requireTracked: false, requireSellable: true);
        $orderDefaults = $this->orderLineDefaults($data, $lines);
        $lines = $this->context->discountAndBonus($lines, $variants, $orderDefaults);
        $serials = $this->lineRules->serials(array_map(fn (array $l) => ['variant_id' => $l['variant_id'], 'quantity' => Decimal::add($l['quantity'], $l['bonus_quantity'], 3), 'serials' => $l['serials'] ?? null], $lines), $variants);

        foreach ($lines as $i => $line) {
            $lines[$i]['tax_rate'] = Decimal::round($line['tax_rate'] ?? $variants[$line['variant_id']]['tax_rate'] ?? '0', 4);
        }
        $currency = $this->context->currency();
        $tolerance = (string) $this->approvalRules->settings($organizationId)['price_tolerance_percent'];
        $lines = $this->priceVariances($lines, $orderDefaults);
        $this->warnings = ! filled($data['purchase_order_id'] ?? null) ? $this->catalogWarnings($data['supplier_id'], $lines, $variants, $tolerance) : [];
        [$lines, $billDiscount] = $this->billDiscount($lines, $data['bill_discount'] ?? null, $currency);
        $totals = PurchaseTotals::calculate($lines, $currency);
        foreach ($lines as $i => $line) {
            $lines[$i]['stock_quantity'] = Decimal::add($line['quantity'], $line['bonus_quantity'], 3);
            // (cost × (100 − discount) × quantity − 100 × bill discount share) ÷ (100 × (quantity + bonus)):
            // exact until the one rounding at the end, so a line without discounts or bonus keeps exactly its unit cost.
            // (Never below 0: a bill discount of the whole bill may exceed a sub-cent line's exact value.)
            $lines[$i]['effective_unit_cost'] = Decimal::max('0.0000', Decimal::div(
                Decimal::sub(
                    Decimal::mul(Decimal::mul((string) $line['unit_cost'], Decimal::sub('100', $line['discount_percent'], 4), 8), (string) $line['quantity'], 11),
                    Decimal::mul('100', $line['bill_discount_amount'], 2),
                    11,
                ),
                Decimal::mul('100', $lines[$i]['stock_quantity'], 3),
                4,
            ));
        }
        $dueDate = $data['due_date'] ?? Carbon::parse($data['invoice_date'])->addDays($supplier['payment_terms_days'])->toDateString();
        $charges = $this->charges(array_values($data['charges'] ?? []));
        $landed = $this->landedCosts($charges, $lines, $totals, $currency);

        return DB::transaction(function () use ($actor, $organizationId, $store, $data, $lines, $serials, $totals, $currency, $dueDate, $charges, $landed, $billDiscount, $tolerance) {
            $order = isset($data['purchase_order_id']) ? $this->lockOrder($data, $store['id'], $lines) : null;
            $overTolerance = $this->overTolerance($actor, $lines, $tolerance, (bool) ($data['approve_variance'] ?? false));

            $receipt = GoodsReceipt::query()->create([
                'organization_id' => $organizationId,
                'number' => $this->sequences->next($organizationId, 'goods_receipt', 'GRN-'),
                'supplier_id' => $data['supplier_id'],
                'branch_id' => $store['branch_id'],
                'store_id' => $store['id'],
                'purchase_order_id' => $order?->id,
                'supplier_invoice_number' => filled($data['supplier_invoice_number'] ?? null) ? trim($data['supplier_invoice_number']) : null,
                'invoice_date' => $data['invoice_date'],
                'due_date' => $dueDate,
                'notes' => $data['notes'] ?? null,
                'currency' => $currency,
                'subtotal' => $totals['subtotal'],
                'tax_total' => $totals['tax_total'],
                'total' => $totals['total'],
                'charges_total' => $landed['charges_total'],
                'charges_tax_total' => $landed['charges_tax_total'],
                'landed_total' => $landed['landed_total'],
                'payable_total' => $landed['payable_total'],
                'bill_discount_type' => $billDiscount['type'],
                'bill_discount_value' => $billDiscount['value'],
                'bill_discount_total' => $billDiscount['total'],
                'variance_approved_by' => $overTolerance === [] ? null : $actor->getAuthIdentifier(),
                'variance_approved_at' => $overTolerance === [] ? null : now(),
                'created_by' => $actor->getAuthIdentifier(),
            ]);

            $now = now();
            foreach ($charges as $i => $charge) {
                $receipt->charges()->create([
                    'organization_id' => $organizationId,
                    'type' => $charge['type'],
                    'description' => $charge['description'],
                    'amount' => $charge['amount'],
                    'tax_amount' => $charge['tax_amount'],
                    'allocation' => $charge['allocation'],
                    'charge_supplier_id' => $charge['charge_supplier_id'],
                    'sort_order' => $i,
                    'created_at' => $now,
                ]);
            }

            $changes = [];
            $created = [];
            foreach ($lines as $i => $line) {
                $batchId = filled($line['batch_number'] ?? null)
                    ? ($this->resolveBatch)($line['variant_id'], $line['batch_number'], $line['expires_on'] ?? null, $line['manufactured_on'] ?? null)->id
                    : null;

                $created[] = $receipt->lines()->create([
                    'organization_id' => $organizationId,
                    'purchase_order_line_id' => $line['purchase_order_line_id'] ?? null,
                    'variant_id' => $line['variant_id'],
                    'batch_id' => $batchId,
                    'quantity' => Decimal::round($line['quantity'], 3),
                    'unit_cost' => Decimal::round($line['unit_cost'], 4),
                    'tax_rate' => $line['tax_rate'],
                    'discount_percent' => $line['discount_percent'],
                    'bonus_quantity' => $line['bonus_quantity'],
                    'effective_unit_cost' => $line['effective_unit_cost'],
                    'bill_discount_amount' => $line['bill_discount_amount'],
                    'ordered_unit_cost' => $line['ordered_unit_cost'],
                    'price_variance_percent' => $line['price_variance_percent'],
                    ...$totals['lines'][$i],
                    'landed_cost' => $landed['lines'][$i]['landed_cost'],
                    'landed_unit_cost' => $landed['lines'][$i]['landed_unit_cost'],
                    'serials' => $serials[$i] ?? null,
                ]);
                // SC3: stock enters at the landed unit cost, so the weighted average includes the charges.
                $changes[] = new StockChange($store['id'], $line['variant_id'], $batchId, MovementType::PurchaseReceipt, $line['stock_quantity'], $landed['lines'][$i]['landed_unit_cost']);
            }

            $reference = new StockReference('goods_receipt', $receipt->id, $receipt->number);
            $this->ledger->post($changes, $reference);
            foreach ($serials as $i => $given) {
                $this->serialRegister->receive($store['id'], $lines[$i]['variant_id'], $given, $reference);
            }
            $this->recordCatalogCosts($receipt->supplier_id, $lines);

            if ($order !== null) {
                $this->updateOrder($order, $lines);
            }

            $this->audit->record('goods_receipt.posted', $receipt, new: [
                'number' => $receipt->number,
                'supplier_id' => $receipt->supplier_id,
                'purchase_order_id' => $receipt->purchase_order_id,
                'supplier_invoice_number' => $receipt->supplier_invoice_number,
                'total' => $receipt->total,
                'charges_total' => $receipt->charges_total,
                'payable_total' => $receipt->payable_total,
                'bill_discount_total' => $receipt->bill_discount_total,
            ]);
            if ($overTolerance !== []) {
                $this->audit->record('goods_receipt.price_variance_approved', $receipt, new: [
                    'number' => $receipt->number,
                    'purchase_order_id' => $receipt->purchase_order_id,
                    'tolerance_percent' => $tolerance,
                    'lines' => $overTolerance,
                ]);
            }

            $this->journals->queue('goods_receipt', $receipt->id);

            return $receipt;
        });
    }

    /**
     * SC4b: per line, the ordered net price snapshot (4 dp) and the variance % of the received
     * net price (before the bill discount) against it; null on lines without an order line.
     *
     * @param  list<array<string, mixed>>  $lines
     * @param  array<int, array{ordered_net: string}>  $orderDefaults
     * @return list<array<string, mixed>>
     */
    private function priceVariances(array $lines, array $orderDefaults): array
    {
        foreach ($lines as $i => $line) {
            $ordered = $orderDefaults[$i]['ordered_net'] ?? null;
            $received = ApprovalPolicy::netUnitCost((string) $line['unit_cost'], $line['discount_percent']);
            $lines[$i]['received_net'] = $received;
            $lines[$i]['ordered_unit_cost'] = $ordered === null ? null : Decimal::round($ordered, 4);
            $lines[$i]['price_variance_percent'] = $ordered === null ? null : ApprovalPolicy::priceVariancePercent($ordered, $received);
        }

        return $lines;
    }

    /**
     * SC4b: lines priced above the order by more than the tolerance need `purchases.approve`
     * and `approve_variance`; otherwise 422 PRICE_VARIANCE listing them. Returns the approved
     * lines (empty when none were over).
     *
     * @param  list<array<string, mixed>>  $lines
     * @return list<array{line: int, variant_id: string, ordered: string, received: string, variance_percent: string}>
     */
    private function overTolerance(TenantUser $actor, array $lines, string $tolerance, bool $approve): array
    {
        $over = [];
        foreach ($lines as $i => $line) {
            if (ApprovalPolicy::overPriceTolerance($line['price_variance_percent'], $tolerance)) {
                $over[] = [
                    'line' => $i,
                    'variant_id' => $line['variant_id'],
                    'ordered' => $line['ordered_unit_cost'],
                    'received' => Decimal::round($line['received_net'], 4),
                    'variance_percent' => $line['price_variance_percent'],
                ];
            }
        }
        if ($over !== [] && (! $approve || ! $this->approvalRules->has($actor, 'purchases.approve'))) {
            throw new BusinessRuleViolation('PRICE_VARIANCE', "Prices above the purchase order by more than {$tolerance} % need a manager's approval.", [
                'tolerance_percent' => $tolerance,
                'lines' => $over,
            ]);
        }

        return $over;
    }

    /**
     * SC4b: direct receipts only — lines priced (net) above the supplier's catalog cost by
     * more than the tolerance, as information (never a block).
     *
     * @param  list<array<string, mixed>>  $lines
     * @param  array<string, array<string, mixed>>  $variants
     * @return list<array{code: string, line: int, variant_id: string, catalog_unit_cost: string, received: string, variance_percent: string, message: string}>
     */
    private function catalogWarnings(string $supplierId, array $lines, array $variants, string $tolerance): array
    {
        $catalog = SupplierProduct::query()->where('supplier_id', $supplierId)->where('is_active', true)
            ->whereIn('variant_id', array_column($lines, 'variant_id'))->pluck('unit_cost', 'variant_id');
        $warnings = [];
        foreach ($lines as $i => $line) {
            $listed = $catalog[$line['variant_id']] ?? null;
            $variance = $listed === null ? null : ApprovalPolicy::priceVariancePercent((string) $listed, $line['received_net']);
            if (! ApprovalPolicy::overPriceTolerance($variance, $tolerance)) {
                continue;
            }
            $received = Decimal::round($line['received_net'], 4);
            $name = $variants[$line['variant_id']]['product_name'] ?? 'Line '.($i + 1);
            $warnings[] = [
                'code' => 'ABOVE_CATALOG_PRICE',
                'line' => $i,
                'variant_id' => $line['variant_id'],
                'catalog_unit_cost' => (string) $listed,
                'received' => $received,
                'variance_percent' => $variance,
                'message' => "{$name}: {$received} is {$variance} % above the supplier's catalog price {$listed}.",
            ];
        }

        return $warnings;
    }

    /**
     * SC4b: the whole-bill discount (amount or % of the lines' net total) spread over the lines
     * (PurchaseTotals::billDiscountShares) as `bill_discount_amount`; 422 above the lines' total.
     *
     * @param  list<array<string, mixed>>  $lines
     * @param  ?array{type?: ?string, value?: ?string}  $input
     * @return array{0: list<array<string, mixed>>, 1: array{type: ?string, value: ?string, total: string}}
     */
    private function billDiscount(array $lines, ?array $input, string $currency): array
    {
        $nets = array_column(PurchaseTotals::calculate($lines, $currency)['lines'], 'line_subtotal');
        $none = Money::zero($currency)->amount();
        if ($input === null || ! filled($input['type'] ?? null) || Decimal::isZero((string) ($input['value'] ?? '0'))) {
            return [array_map(fn (array $l) => $l + ['bill_discount_amount' => $none], $lines), ['type' => null, 'value' => null, 'total' => $none]];
        }

        $type = (string) $input['type'];
        $value = Decimal::round((string) $input['value'], 4);
        $net = array_reduce($nets, fn (string $sum, string $n) => Decimal::add($sum, $n, 2), '0');
        $total = PurchaseTotals::billDiscountTotal($type, $value, $net, $currency);
        if (Decimal::compare($total, $net) > 0) {
            throw ValidationException::withMessages(['bill_discount.value' => ["The bill discount cannot be more than the lines' total ({$net})."]]);
        }
        $shares = PurchaseTotals::billDiscountShares($nets, $total, $currency);
        foreach ($lines as $i => $line) {
            $lines[$i]['bill_discount_amount'] = $shares[$i];
        }

        return [$lines, ['type' => $type, 'value' => $value, 'total' => $total]];
    }

    /**
     * SC3: normalized charges; a charge supplier must be an active supplier.
     *
     * @param  list<array<string, mixed>>  $charges
     * @return list<array{type: string, description: ?string, amount: string, tax_amount: string, allocation: string, charge_supplier_id: ?string}>
     */
    private function charges(array $charges): array
    {
        $normalized = [];
        foreach ($charges as $i => $charge) {
            $supplierId = $charge['charge_supplier_id'] ?? null;
            if ($supplierId !== null) {
                $this->context->requireActiveSupplier($supplierId, "charges.{$i}.charge_supplier_id");
            }
            $normalized[] = [
                'type' => (string) $charge['type'],
                'description' => filled($charge['description'] ?? null) ? trim((string) $charge['description']) : null,
                'amount' => Decimal::round((string) $charge['amount'], 2),
                'tax_amount' => Decimal::round((string) ($charge['tax_amount'] ?? '0'), 2),
                'allocation' => (string) $charge['allocation'],
                'charge_supplier_id' => $supplierId,
            ];
        }

        return $normalized;
    }

    /**
     * SC3: each charge spread over the lines (largest remainder, exact), the landed unit cost
     * per line, and the receipt's landed and payable totals.
     *
     * @param  list<array{type: string, description: ?string, amount: string, tax_amount: string, allocation: string, charge_supplier_id: ?string}>  $charges
     * @param  list<array<string, mixed>>  $lines
     * @param  array{lines: list<array{line_subtotal: string}>, subtotal: string, total: string}  $totals
     * @return array{lines: list<array{landed_cost: string, landed_unit_cost: string}>, charges_total: string, charges_tax_total: string, landed_total: string, payable_total: string}
     */
    private function landedCosts(array $charges, array $lines, array $totals, string $currency): array
    {
        $allocated = $charges === []
            ? ['lines' => array_fill(0, count($lines), Money::zero($currency)->amount())]
            : LandedCostAllocator::allocate($charges, array_map(fn (array $l, int $i) => [
                'quantity' => $l['stock_quantity'],
                'value' => $totals['lines'][$i]['line_subtotal'],
            ], $lines, array_keys($lines)), $currency);

        $chargesTotal = Money::zero($currency);
        $chargesTax = Money::zero($currency);
        $payable = Money::of($totals['total'], $currency);
        foreach ($charges as $charge) {
            $chargesTotal = $chargesTotal->plus(Money::of($charge['amount'], $currency));
            $chargesTax = $chargesTax->plus(Money::of($charge['tax_amount'], $currency));
            if ($charge['charge_supplier_id'] === null) {
                $payable = $payable->plus(Money::of($charge['amount'], $currency))->plus(Money::of($charge['tax_amount'], $currency));
            }
        }

        return [
            'lines' => array_map(fn (array $l, int $i) => [
                'landed_cost' => $allocated['lines'][$i],
                'landed_unit_cost' => LandedCostAllocator::landedUnitCost($l['effective_unit_cost'], $allocated['lines'][$i], $l['stock_quantity']),
            ], $lines, array_keys($lines)),
            'charges_total' => $chargesTotal->amount(),
            'charges_tax_total' => $chargesTax->amount(),
            'landed_total' => Money::of($totals['subtotal'], $currency)->plus($chargesTotal)->amount(),
            'payable_total' => $payable->amount(),
        ];
    }

    /**
     * SC1: the supplier's catalog rows for the received variants remember the cost of this
     * receipt (the last line wins when a variant appears twice). Rows are never created here.
     *
     * @param  list<array<string, mixed>>  $lines
     */
    private function recordCatalogCosts(string $supplierId, array $lines): void
    {
        $costs = [];
        foreach ($lines as $line) {
            $costs[$line['variant_id']] = Decimal::round($line['unit_cost'], 4);
        }
        $now = now();
        foreach ($costs as $variantId => $cost) {
            SupplierProduct::query()->where('supplier_id', $supplierId)->where('variant_id', $variantId)
                ->update(['last_purchase_cost' => $cost, 'last_purchased_at' => $now]);
        }
    }

    /**
     * ST2a: per line, the discount % and bonus quantity of the order line it is received
     * against (unlocked read: order lines cannot change once the order is placed).
     *
     * @param  array<string, mixed>  $data
     * @param  list<array<string, mixed>>  $lines
     * @return array<int, array{discount_percent: string, bonus_quantity: string, ordered_net: string}>
     */
    private function orderLineDefaults(array $data, array $lines): array
    {
        $ids = array_values(array_filter(array_column($lines, 'purchase_order_line_id')));
        if (! filled($data['purchase_order_id'] ?? null) || $ids === []) {
            return [];
        }
        $orderLines = PurchaseOrderLine::query()->where('purchase_order_id', $data['purchase_order_id'])->whereKey($ids)
            ->get(['id', 'variant_id', 'unit_cost', 'discount_percent', 'bonus_quantity', 'received_quantity'])->keyBy('id');

        $defaults = [];
        foreach ($lines as $i => $line) {
            $orderLine = $orderLines[$line['purchase_order_line_id'] ?? ''] ?? null;
            if ($orderLine !== null && $orderLine->variant_id === $line['variant_id']) {
                // The order's free units come with its first delivery only, so later part-deliveries do not count them again.
                $bonus = Decimal::isZero($orderLine->received_quantity) ? $orderLine->bonus_quantity : '0';
                $defaults[$i] = [
                    'discount_percent' => $orderLine->discount_percent,
                    'bonus_quantity' => $bonus,
                    // SC4b: the ordered net price, for the price check.
                    'ordered_net' => ApprovalPolicy::netUnitCost($orderLine->unit_cost, $orderLine->discount_percent),
                ];
            }
        }

        return $defaults;
    }

    /**
     * Locks the order and checks every line is open on it.
     *
     * @param  array<string, mixed>  $data
     * @param  list<array<string, mixed>>  $lines
     */
    private function lockOrder(array $data, string $storeId, array $lines): PurchaseOrder
    {
        $order = PurchaseOrder::query()->whereKey($data['purchase_order_id'])->lockForUpdate()->first()
            ?? throw ValidationException::withMessages(['purchase_order_id' => ['The selected purchase order does not exist.']]);

        if (! $order->status->acceptsReceipts()) {
            throw new BusinessRuleViolation('PURCHASE_ORDER_NOT_OPEN', "Purchase order {$order->number} is {$order->status->value}.");
        }
        if ($order->supplier_id !== $data['supplier_id'] || $order->store_id !== $storeId) {
            throw ValidationException::withMessages(['purchase_order_id' => ['The purchase order is for another supplier or store.']]);
        }

        $orderLines = $order->lines()->get()->keyBy('id');
        $receiving = [];
        $errors = [];
        foreach ($lines as $i => $line) {
            $orderLine = $orderLines[$line['purchase_order_line_id'] ?? ''] ?? null;
            if ($orderLine === null || $orderLine->variant_id !== $line['variant_id']) {
                $errors["lines.{$i}.purchase_order_line_id"] = ['Each line must match a line of the purchase order.'];

                continue;
            }
            $receiving[$orderLine->id] = Decimal::add($receiving[$orderLine->id] ?? '0', $line['quantity'], 3);
            $open = Decimal::sub($orderLine->quantity, $orderLine->received_quantity, 3);
            if (Decimal::compare($receiving[$orderLine->id], $open) > 0) {
                $errors["lines.{$i}.quantity"] = ["Only {$open} still open on the order."];
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $order;
    }

    /**
     * @param  list<array<string, mixed>>  $lines
     */
    private function updateOrder(PurchaseOrder $order, array $lines): void
    {
        $orderLines = $order->lines()->get()->keyBy('id');
        foreach ($lines as $line) {
            /** @var PurchaseOrderLine $orderLine */
            $orderLine = $orderLines[$line['purchase_order_line_id']];
            $orderLine->received_quantity = Decimal::add($orderLine->received_quantity, $line['quantity'], 3);
            $orderLine->save();
        }

        $complete = $orderLines->every(fn (PurchaseOrderLine $l) => Decimal::compare($l->received_quantity, $l->quantity) >= 0);
        $from = $order->status;
        $order->forceFill(['status' => $complete ? PurchaseOrderStatus::Received : PurchaseOrderStatus::PartiallyReceived])->save();
        if ($order->status !== $from) {
            $this->history->order($order, $from->value, $order->status->value);
        }
    }
}
