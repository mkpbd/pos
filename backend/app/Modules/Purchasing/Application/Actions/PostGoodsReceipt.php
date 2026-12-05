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
use App\Modules\Purchasing\Application\Services\PurchasePacks;
use App\Modules\Purchasing\Application\Services\PurchasingContext;
use App\Modules\Purchasing\Application\Services\SupplierPriceHistory;
use App\Modules\Purchasing\Domain\GoodsReceiptStatus;
use App\Modules\Purchasing\Domain\LandedCost\LandedCostAllocator;
use App\Modules\Purchasing\Domain\Procurement\ApprovalPolicy;
use App\Modules\Purchasing\Domain\PurchaseOrderStatus;
use App\Modules\Purchasing\Domain\PurchaseTotals;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceiptCharge;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceiptLine;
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
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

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
 *
 * SC5: quality check. A line's `quantity` is what was delivered; `rejected_quantity` (with a
 * reason) of it is refused, and only the accepted quantity (quantity − rejected) is billed,
 * stocked, counted against the order and posted — every "quantity" above means the accepted one.
 * Free units are always accepted (a rejection counts against the paid units, at most all of
 * them), so a line's stock is accepted + bonus. Serial-tracked lines name the accepted units'
 * serials. With the organization's `inspection_required` setting on, a receipt is first stored
 * `awaiting_inspection` (lines, charges and totals as delivered; nothing posted: no stock,
 * serials, payable, journal or order quantities) and inspect() later posts it exactly like a
 * one-step receipt, with the rejections given then.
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
        // SC8: lines entered in packs (cartons), defaulting to the order line's pack.
        private readonly PurchasePacks $packs,
        // SC8: supplier price history (accepted lines, when the receipt posts).
        private readonly SupplierPriceHistory $priceHistory,
    ) {}

    /**
     * SC4b: information for the last posted receipt (direct receipts priced above the supplier's
     * catalog); returned with the created receipt, never a block.
     *
     * @var list<array<string, mixed>>
     */
    public array $warnings = [];

    /**
     * @param  array{supplier_id: string, store_id: string, purchase_order_id?: ?string, supplier_invoice_number?: ?string, invoice_date: string, due_date?: ?string, notes?: ?string, lines: list<array{variant_id: string, quantity: string, unit_cost: string, tax_rate?: ?string, discount_percent?: ?string, bonus_quantity?: ?string, purchase_order_line_id?: ?string, batch_number?: ?string, expires_on?: ?string, manufactured_on?: ?string, rejected_quantity?: ?string, rejection_reason?: ?string, rejection_note?: ?string}>, charges?: list<array{type: string, description?: ?string, amount: string, tax_amount?: ?string, allocation: string, charge_supplier_id?: ?string}>, bill_discount?: ?array{type: string, value: string}, approve_variance?: bool}  $data
     */
    public function __invoke(TenantUser $actor, array $data): GoodsReceipt
    {
        // SC5: two-step receiving stores the receipt for the quality check first.
        $awaiting = (bool) $this->approvalRules->settings($this->context->organizationId())['inspection_required'];
        $prepared = $this->prepare($actor, $data, $awaiting);

        return DB::transaction(fn () => $this->write($actor, $prepared, null));
    }

    /**
     * SC5: the quality check of a receipt awaiting inspection — the rejected quantity, reason and
     * note per line (lines left out are accepted in full; serial-tracked lines with a rejection
     * name the accepted serials, out of those delivered) — then posted like a one-step receipt,
     * in one transaction. Idempotent: an already posted receipt is returned unchanged.
     *
     * @param  list<array{line_id: string, rejected_quantity?: ?string, rejection_reason?: ?string, rejection_note?: ?string, serials?: ?list<string>}>  $inspection
     */
    public function inspect(TenantUser $actor, GoodsReceipt $receipt, array $inspection): GoodsReceipt
    {
        if (! $actor->canAccessBranch($receipt->branch_id)) {
            throw new NotFoundHttpException;
        }
        if ($receipt->status === GoodsReceiptStatus::Posted) {
            return $receipt;
        }
        $prepared = $this->prepare($actor, $this->inspectionData($receipt, array_values($inspection)), false, $receipt);

        return DB::transaction(function () use ($actor, $receipt, $prepared) {
            $locked = GoodsReceipt::query()->whereKey($receipt->id)->lockForUpdate()->first() ?? throw new NotFoundHttpException;

            return $locked->status === GoodsReceiptStatus::Posted ? $locked : $this->write($actor, $prepared, $locked);
        });
    }

    /**
     * Validation and every computed value (outside the transaction).
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function prepare(TenantUser $actor, array $data, bool $awaiting, ?GoodsReceipt $existing = null): array
    {
        $organizationId = $this->context->organizationId();
        $supplier = $this->context->requireActiveSupplier($data['supplier_id']);
        $store = $this->storeAccess->require($actor, $data['store_id']);
        $lines = array_values($data['lines']);
        // SC8: a line in packs gets its quantity and unit cost in stock units here (a receipt awaiting
        // inspection keeps the packs it was stored with: its lines carry no `pack`).
        if ($existing === null) {
            $lines = $this->packs->apply($organizationId, $lines, $this->packs->orderDefaults($data['purchase_order_id'] ?? null, $lines));
        }
        $variants = $this->lineRules->validate($organizationId, $lines, 'in', requireTracked: false, requireSellable: true);
        $orderDefaults = $this->orderLineDefaults($data, $lines);
        $lines = $this->context->discountAndBonus($lines, $variants, $orderDefaults);
        // SC5: from here on `quantity` is the accepted quantity (the delivered one is kept apart).
        $lines = $this->rejections($lines, $variants, $awaiting);
        $serials = $this->lineRules->serials(array_map(fn (array $l) => ['variant_id' => $l['variant_id'], 'quantity' => Decimal::add($l['quantity'], $l['bonus_quantity'], 3), 'serials' => $l['serials'] ?? null], $lines), $variants);

        foreach ($lines as $i => $line) {
            $lines[$i]['tax_rate'] = Decimal::round($line['tax_rate'] ?? $variants[$line['variant_id']]['tax_rate'] ?? '0', 4);
        }
        $currency = $this->context->currency();
        $tolerance = (string) $this->approvalRules->settings($organizationId)['price_tolerance_percent'];
        $lines = $this->priceVariances($lines, $orderDefaults);
        $this->warnings = $existing === null && ! filled($data['purchase_order_id'] ?? null) ? $this->catalogWarnings($data['supplier_id'], $lines, $variants, $tolerance) : [];
        [$lines, $billDiscount] = $this->billDiscount($lines, $data['bill_discount'] ?? null, $currency);
        $totals = PurchaseTotals::calculate($lines, $currency);
        foreach ($lines as $i => $line) {
            $lines[$i]['stock_quantity'] = Decimal::add($line['quantity'], $line['bonus_quantity'], 3);
            // (cost × (100 − discount) × quantity − 100 × bill discount share) ÷ (100 × (quantity + bonus)):
            // exact until the one rounding at the end, so a line without discounts or bonus keeps exactly its unit cost.
            // (Never below 0: a bill discount of the whole bill may exceed a sub-cent line's exact value.)
            // SC5: a line rejected in full (nothing stocked) keeps its net unit cost.
            $lines[$i]['effective_unit_cost'] = Decimal::isZero($lines[$i]['stock_quantity'])
                ? Decimal::round(ApprovalPolicy::netUnitCost((string) $line['unit_cost'], $line['discount_percent']), 4)
                : Decimal::max('0.0000', Decimal::div(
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
        if ($charges !== [] && array_filter($lines, fn (array $l) => ! Decimal::isZero($l['stock_quantity'])) === []) {
            throw ValidationException::withMessages(['charges' => ['Charges need accepted goods to be spread over; every line is rejected.']]);
        }
        $landed = $this->landedCosts($charges, $lines, $totals, $currency);

        return [
            'organization_id' => $organizationId,
            'store' => $store,
            'data' => $data,
            'lines' => $lines,
            'serials' => $serials,
            'totals' => $totals,
            'currency' => $currency,
            'due_date' => $dueDate,
            'charges' => $charges,
            'landed' => $landed,
            'bill_discount' => $billDiscount,
            'tolerance' => $tolerance,
            'awaiting' => $awaiting,
            // SC5: the price check (and its approval) was done when the receipt was stored for inspection.
            'preapproved' => $existing !== null,
        ];
    }

    /**
     * Writes the receipt in the caller's transaction: a new one (posted, or awaiting inspection)
     * or, after the quality check, the receipt that was awaiting it (updated in place).
     *
     * @param  array<string, mixed>  $p  from prepare()
     */
    private function write(TenantUser $actor, array $p, ?GoodsReceipt $existing): GoodsReceipt
    {
        ['data' => $data, 'store' => $store, 'lines' => $lines, 'totals' => $totals, 'landed' => $landed, 'awaiting' => $awaiting, 'organization_id' => $organizationId] = $p;
        $order = isset($data['purchase_order_id']) ? $this->lockOrder($data, $store['id'], $lines, checkOpen: ! $awaiting) : null;
        $overTolerance = $this->overTolerance($actor, $lines, $p['tolerance'], (bool) ($data['approve_variance'] ?? false), $p['preapproved']);

        $amounts = [
            'subtotal' => $totals['subtotal'],
            'tax_total' => $totals['tax_total'],
            'total' => $totals['total'],
            'charges_total' => $landed['charges_total'],
            'charges_tax_total' => $landed['charges_tax_total'],
            'landed_total' => $landed['landed_total'],
            'payable_total' => $landed['payable_total'],
            'bill_discount_type' => $p['bill_discount']['type'],
            'bill_discount_value' => $p['bill_discount']['value'],
            'bill_discount_total' => $p['bill_discount']['total'],
            'status' => $awaiting ? GoodsReceiptStatus::AwaitingInspection : GoodsReceiptStatus::Posted,
        ];
        if ($existing !== null) {
            $receipt = $existing;
            $receipt->forceFill($amounts)->save();
        } else {
            $receipt = GoodsReceipt::query()->create($amounts + [
                'organization_id' => $organizationId,
                'number' => $this->sequences->next($organizationId, 'goods_receipt', 'GRN-'),
                'supplier_id' => $data['supplier_id'],
                'branch_id' => $store['branch_id'],
                'store_id' => $store['id'],
                'purchase_order_id' => $order?->id,
                'supplier_invoice_number' => filled($data['supplier_invoice_number'] ?? null) ? trim($data['supplier_invoice_number']) : null,
                'invoice_date' => $data['invoice_date'],
                'due_date' => $p['due_date'],
                'notes' => $data['notes'] ?? null,
                'currency' => $p['currency'],
                'variance_approved_by' => $overTolerance === [] ? null : $actor->getAuthIdentifier(),
                'variance_approved_at' => $overTolerance === [] ? null : now(),
                'created_by' => $actor->getAuthIdentifier(),
            ]);

            $now = now();
            foreach ($p['charges'] as $i => $charge) {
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
        }

        $existingLines = $existing === null ? collect() : $existing->lines()->get()->keyBy('id');
        $changes = [];
        foreach ($lines as $i => $line) {
            $batchId = $line['batch_id'] ?? (filled($line['batch_number'] ?? null)
                ? ($this->resolveBatch)($line['variant_id'], $line['batch_number'], $line['expires_on'] ?? null, $line['manufactured_on'] ?? null)->id
                : null);

            $values = [
                'purchase_order_line_id' => $line['purchase_order_line_id'] ?? null,
                'variant_id' => $line['variant_id'],
                'batch_id' => $batchId,
                // SC5: the delivered quantity; the rejected part is recorded beside it.
                'quantity' => $line['delivered_quantity'],
                'rejected_quantity' => $line['rejected_quantity'],
                'rejection_reason' => $line['rejection_reason'],
                'rejection_note' => $line['rejection_note'],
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
                'serials' => $p['serials'][$i] ?? null,
                ...($line['pack'] ?? []),
            ];
            if (isset($line['id'])) {
                /** @var GoodsReceiptLine $model */
                $model = $existingLines[$line['id']];
                $model->fill($values)->save();
            } else {
                $receipt->lines()->create($values + ['organization_id' => $organizationId]);
            }
            // SC3: stock enters at the landed unit cost, so the weighted average includes the charges.
            if (! Decimal::isZero($line['stock_quantity'])) {
                $changes[] = new StockChange($store['id'], $line['variant_id'], $batchId, MovementType::PurchaseReceipt, $line['stock_quantity'], $landed['lines'][$i]['landed_unit_cost']);
            }
        }

        if ($overTolerance !== [] && ! $p['preapproved']) {
            $this->audit->record('goods_receipt.price_variance_approved', $receipt, new: [
                'number' => $receipt->number,
                'purchase_order_id' => $receipt->purchase_order_id,
                'tolerance_percent' => $p['tolerance'],
                'lines' => $overTolerance,
            ]);
        }
        if ($awaiting) {
            $this->audit->record('goods_receipt.awaiting_inspection', $receipt, new: [
                'number' => $receipt->number,
                'supplier_id' => $receipt->supplier_id,
                'purchase_order_id' => $receipt->purchase_order_id,
                'supplier_invoice_number' => $receipt->supplier_invoice_number,
                'total' => $receipt->total,
            ]);

            return $receipt;
        }

        $reference = new StockReference('goods_receipt', $receipt->id, $receipt->number);
        if ($changes !== []) {
            $this->ledger->post($changes, $reference);
        }
        foreach ($p['serials'] as $i => $given) {
            if ($given !== []) {
                $this->serialRegister->receive($store['id'], $lines[$i]['variant_id'], $given, $reference);
            }
        }
        $this->recordCatalogCosts($receipt->supplier_id, $lines);
        $this->priceHistory->receipt($organizationId, $receipt->supplier_id, $receipt->id, $receipt->invoice_date->toDateString(), $lines);

        if ($order !== null) {
            $this->updateOrder($order, $lines);
        }

        $rejected = array_values(array_filter(array_map(fn (array $l) => Decimal::isZero($l['rejected_quantity']) ? null : [
            'variant_id' => $l['variant_id'],
            'delivered' => $l['delivered_quantity'],
            'rejected' => $l['rejected_quantity'],
            'reason' => $l['rejection_reason'],
        ], $lines)));
        if ($existing !== null) {
            $this->audit->record('goods_receipt.inspected', $receipt, new: ['number' => $receipt->number, 'rejected_lines' => $rejected]);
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
            'rejected_lines' => count($rejected),
        ]);

        $this->journals->queue('goods_receipt', $receipt->id);

        return $receipt;
    }

    /**
     * SC5: per line, the delivered quantity, the rejected part (at most the delivered quantity, in
     * whole units for whole-unit products, with a reason) and `quantity` set to the accepted
     * quantity. While awaiting inspection nothing is rejected yet.
     *
     * @param  list<array<string, mixed>>  $lines
     * @param  array<string, array<string, mixed>>  $variants
     * @return list<array<string, mixed>>
     */
    private function rejections(array $lines, array $variants, bool $awaiting): array
    {
        $errors = [];
        foreach ($lines as $i => $line) {
            $key = $line['error_key'] ?? "lines.{$i}";
            $delivered = Decimal::round((string) $line['quantity'], 3);
            $rejected = $awaiting ? '0.000' : Decimal::round((string) ($line['rejected_quantity'] ?? '0'), 3);
            $reason = Decimal::isZero($rejected) ? null : ($line['rejection_reason'] ?? null);
            $variant = $variants[$line['variant_id']] ?? null;
            if (Decimal::compare($rejected, $delivered) > 0) {
                $errors["{$key}.rejected_quantity"] = [__('At most the delivered quantity (:delivered) can be rejected.', ['delivered' => $delivered])];
            } elseif ($variant !== null && ! $variant['allow_decimal'] && ! Decimal::isWhole($rejected)) {
                $errors["{$key}.rejected_quantity"] = [__(':product is counted in whole units (:unit).', ['product' => $variant['product_name'], 'unit' => $variant['unit_code']])];
            }
            if (! Decimal::isZero($rejected) && ! filled($reason)) {
                $errors["{$key}.rejection_reason"] = ['Choose why the goods were rejected.'];
            }
            $lines[$i]['delivered_quantity'] = $delivered;
            $lines[$i]['rejected_quantity'] = $rejected;
            $lines[$i]['rejection_reason'] = filled($reason) ? (string) $reason : null;
            $lines[$i]['rejection_note'] = filled($reason) && filled($line['rejection_note'] ?? null) ? trim((string) $line['rejection_note']) : null;
            $lines[$i]['quantity'] = Decimal::sub($delivered, $rejected, 3);
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $lines;
    }

    /**
     * SC5: the posting input of a receipt awaiting inspection, as stored, with the inspection's
     * rejections (errors keyed by the inspection's line index).
     *
     * @param  list<array<string, mixed>>  $inspection
     * @return array<string, mixed>
     */
    private function inspectionData(GoodsReceipt $receipt, array $inspection): array
    {
        $lines = $receipt->lines()->orderBy('id')->get()->keyBy('id');
        $given = [];
        $errors = [];
        foreach ($inspection as $i => $row) {
            $lineId = (string) ($row['line_id'] ?? '');
            if (! isset($lines[$lineId])) {
                $errors["lines.{$i}.line_id"] = ['This line is not on the receipt.'];
            } elseif (isset($given[$lineId])) {
                $errors["lines.{$i}.line_id"] = ['This line is inspected twice.'];
            } else {
                $given[$lineId] = $row + ['index' => $i];
            }
        }

        $data = [];
        foreach ($lines as $id => $line) {
            /** @var GoodsReceiptLine $line */
            $row = $given[$id] ?? null;
            $rejected = (string) ($row['rejected_quantity'] ?? '0');
            $serials = $line->serials;
            if ($serials !== null && $row !== null && ! Decimal::isZero($rejected) && Decimal::compare($rejected, $line->quantity) <= 0) {
                $serials = array_values(array_filter(array_map(fn ($s) => trim((string) $s), (array) ($row['serials'] ?? [])), fn (string $s) => $s !== ''));
                $delivered = array_map('mb_strtolower', $line->serials);
                $unknown = array_values(array_filter($serials, fn (string $s) => ! in_array(mb_strtolower($s), $delivered, true)));
                if ($unknown !== []) {
                    $errors["lines.{$row['index']}.serials"] = [__('Serial :serial was not delivered on this line.', ['serial' => $unknown[0]])];
                }
            }
            $data[] = [
                'id' => $line->id,
                'error_key' => $row === null ? null : "lines.{$row['index']}",
                'variant_id' => $line->variant_id,
                'purchase_order_line_id' => $line->purchase_order_line_id,
                'batch_id' => $line->batch_id,
                'quantity' => $line->quantity,
                'unit_cost' => $line->unit_cost,
                'tax_rate' => $line->tax_rate,
                'discount_percent' => $line->discount_percent,
                'bonus_quantity' => $line->bonus_quantity,
                'serials' => $serials,
                'rejected_quantity' => $rejected,
                'rejection_reason' => $row['rejection_reason'] ?? null,
                'rejection_note' => $row['rejection_note'] ?? null,
            ];
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return [
            'supplier_id' => $receipt->supplier_id,
            'store_id' => $receipt->store_id,
            'purchase_order_id' => $receipt->purchase_order_id,
            'supplier_invoice_number' => $receipt->supplier_invoice_number,
            'invoice_date' => $receipt->invoice_date->toDateString(),
            'due_date' => $receipt->due_date?->toDateString(),
            'notes' => $receipt->notes,
            'lines' => array_map(fn (array $l) => array_filter($l, fn ($v) => $v !== null), $data),
            'charges' => $receipt->charges()->get()->map(fn (GoodsReceiptCharge $c) => [
                'type' => $c->type->value,
                'description' => $c->description,
                'amount' => $c->amount,
                'tax_amount' => $c->tax_amount,
                'allocation' => $c->allocation->value,
                'charge_supplier_id' => $c->charge_supplier_id,
            ])->values()->all(),
            'bill_discount' => $receipt->bill_discount_type === null ? null : ['type' => $receipt->bill_discount_type, 'value' => (string) $receipt->bill_discount_value],
        ];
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
    private function overTolerance(TenantUser $actor, array $lines, string $tolerance, bool $approve, bool $checked = false): array
    {
        if ($checked) {
            return [];
        }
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
            throw ValidationException::withMessages(['bill_discount.value' => [__('The bill discount cannot be more than the lines\' total (:net).', ['net' => $net])]]);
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
                // SC5: a line rejected in full gets no charges (nothing to spread them over).
                'landed_unit_cost' => Decimal::isZero($l['stock_quantity']) ? $l['effective_unit_cost']
                    : LandedCostAllocator::landedUnitCost($l['effective_unit_cost'], $allocated['lines'][$i], $l['stock_quantity']),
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
     * Locks the order and checks every line is open on it (SC5: the accepted quantity; a receipt
     * stored for inspection is only checked against the order's lines, its quantities when inspected).
     *
     * @param  array<string, mixed>  $data
     * @param  list<array<string, mixed>>  $lines
     */
    private function lockOrder(array $data, string $storeId, array $lines, bool $checkOpen = true): PurchaseOrder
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
            if ($checkOpen && Decimal::compare($receiving[$orderLine->id], $open) > 0) {
                $errors[($line['error_key'] ?? "lines.{$i}").'.quantity'] = [__('Only :open still open on the order.', ['open' => $open])];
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
