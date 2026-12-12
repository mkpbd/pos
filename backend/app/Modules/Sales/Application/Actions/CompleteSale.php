<?php

namespace App\Modules\Sales\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Inventory\Application\Contracts\SerialRegister;
use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Application\Services\StoreAccess;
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
use App\Modules\Sales\Application\Events\SaleCompleted;
use App\Modules\Sales\Application\Services\CustomerCredit;
use App\Modules\Sales\Application\Services\SalesContext;
use App\Modules\Sales\Application\Services\StoredValueTenders;
use App\Modules\Sales\Application\Services\TillCheckout;
use App\Modules\Sales\Domain\ExchangeTender;
use App\Modules\Sales\Domain\LayawayTender;
use App\Modules\Sales\Domain\PaymentMethod;
use App\Modules\Sales\Domain\PaymentSettlement;
use App\Modules\Sales\Domain\SaleStatus;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Sales\Infrastructure\Models\SaleLine;
use App\Modules\Sales\Infrastructure\Models\SaleLineSerial;
use App\Modules\Sales\Infrastructure\Models\SaleLineStock;
use App\Modules\Sales\Infrastructure\Models\SalePayment;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\MobileWallet;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use LogicException;

/**
 * Critical workflows #8 and #9: successful checkout and inventory deduction.
 *
 * Prices the cart on the server (CartPricer, through TillCheckout: POS1a promotion locks,
 * redemptions and the managers' approvals it used), settles the payments, and then — in one
 * transaction — numbers the invoice, deducts stock through the ledger (FEFO batches,
 * INSUFFICIENT_STOCK unless the branch allows negative stock), and writes the immutable
 * invoice with its cost snapshot, batch allocations, serial numbers and payments.
 * The cashier needs an open register session: the money goes into the payments ledger
 * (cash into that drawer). Loyalty points are redeemed and earned in the same transaction.
 * Any failure rolls everything back. Idempotency is enforced by the calling endpoint.
 */
class CompleteSale
{
    public function __construct(
        private readonly SalesContext $context,
        private readonly StoreAccess $storeAccess,
        private readonly CustomerCredit $credit,
        private readonly StockLedger $stockLedger,
        private readonly SequenceGenerator $sequences,
        private readonly PaymentLedger $payments,
        private readonly LoyaltyProgram $loyalty,
        // POS1a: promotion locks and redemptions, approvals consumed.
        private readonly TillCheckout $tillCheckout,
        // POS1b: store credit and gift card tenders.
        private readonly StoredValueTenders $storedValue,
        // ST2d: sold serials leave the serial register.
        private readonly SerialRegister $serialRegister,
        // ACC1: the sale's journal is posted after commit.
        private readonly JournalPoster $journals,
        // HR3c: the salesperson must be able to sell in the store's branch.
        private readonly UserDirectory $users,
    ) {}

    /**
     * @param  array{store_id: string, customer_id?: ?string, lines: list<array{variant_id: string, quantity: string, discount?: ?array{type: string, value: string}, serials?: ?list<string>}>, invoice_discount?: ?array{type: string, value: string}, notes?: ?string, payments: list<array{method: string, amount: string, reference?: ?string, wallet?: ?string}>}  $data
     * @param  ?ExchangeTender  $exchange  POS1c (ExchangeItems only): the returned value paying part of the sale
     * @param  ?LayawayTender  $layaway  LAY1 (CompleteLayaway only): the deposits paying part of the pickup sale
     *
     * @throws ValidationException|BusinessRuleViolation
     */
    public function __invoke(TenantUser $actor, array $data, ?ExchangeTender $exchange = null, ?LayawayTender $layaway = null): Sale
    {
        // POS1a: priced inside the transaction, so promotion usage limits count under their locks.
        return DB::transaction(fn () => $this->complete($actor, $data, $exchange, $layaway));
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function complete(TenantUser $actor, array $data, ?ExchangeTender $exchange, ?LayawayTender $layaway): Sale
    {
        $organizationId = $this->context->organizationId();
        $store = $this->storeAccess->require($actor, $data['store_id']);
        [$priced, $variants, $customer, $till] = $this->tillCheckout->price($actor, $store, $data);
        $soldBy = $this->salesperson($actor, $store['branch_id'], $data['sold_by_user_id'] ?? null);
        if (($priced['coupon']['status'] ?? null) === 'invalid') {
            throw new BusinessRuleViolation('COUPON_INVALID', $priced['coupon']['message'] ?? 'This coupon code is not valid.', [
                'code' => $priced['coupon']['code'],
                'reason' => $priced['coupon']['reason'],
            ]);
        }
        $lines = array_values($data['lines']);
        $serials = $this->serials($lines, $variants);

        $currency = $priced['currency'];
        $this->storedValue->assertTenders(array_values($data['payments'] ?? []), $customer);
        $tenders = array_map(fn (array $p) => [
            'method' => PaymentMethod::from($p['method']),
            'amount' => (string) $p['amount'],
            'reference' => filled($p['reference'] ?? null) ? trim($p['reference']) : null,
            // WAL1: the mobile wallet (bKash, Nagad…) of a mobile banking payment.
            'wallet' => MobileWallet::forMethod($p['method'], $p['wallet'] ?? null),
        ], array_values($data['payments'] ?? []));
        // POS1c: the exchange's returned value comes first (it never gives change).
        if ($exchange !== null && ! Decimal::isZero($exchange->amount)) {
            if (Money::of($exchange->amount, $currency)->greaterThan(Money::of($priced['total'], $currency))) {
                throw new LogicException("The exchange value {$exchange->amount} exceeds the sale total {$priced['total']}.");
            }
            array_unshift($tenders, ['method' => PaymentMethod::Exchange, 'amount' => $exchange->amount, 'reference' => $exchange->returnNumber]);
        }
        // LAY1: the layaway's deposits come first too (money taken earlier; never change).
        if ($layaway !== null && ! Decimal::isZero($layaway->amount)) {
            if (Money::of($layaway->amount, $currency)->greaterThan(Money::of($priced['total'], $currency))) {
                throw new LogicException("The layaway deposits {$layaway->amount} exceed the sale total {$priced['total']}.");
            }
            array_unshift($tenders, ['method' => PaymentMethod::Layaway, 'amount' => $layaway->amount, 'reference' => $layaway->layawayNumber]);
        }
        $settlement = PaymentSettlement::settle(Money::of($priced['total'], $currency), $tenders, $priced['cash_rounding'] ?? null);

        $hasDue = Decimal::compare($settlement['due'], '0') > 0;
        if ($hasDue && $customer === null) {
            throw new BusinessRuleViolation('CUSTOMER_REQUIRED', 'Choose a customer to leave an amount due; walk-in sales must be paid in full.', ['due' => $settlement['due']]);
        }
        if ($hasDue && ! Gate::forUser($actor)->allows('sales.credit')) {
            throw new BusinessRuleViolation('CREDIT_SALE_NOT_ALLOWED', 'You are not allowed to sell on credit; collect the full amount.', ['due' => $settlement['due']]);
        }
        $redeemed = array_reduce(
            array_filter($settlement['payments'], fn (array $p) => $p['method'] === PaymentMethod::LoyaltyPoints),
            fn (string $sum, array $p) => Decimal::add($sum, $p['amount'], 2),
            '0.00',
        );
        if (! Decimal::isZero($redeemed) && $customer === null) {
            throw new BusinessRuleViolation('CUSTOMER_REQUIRED', 'Choose the customer whose loyalty points are redeemed.');
        }

        return DB::transaction(function () use ($actor, $organizationId, $store, $priced, $variants, $customer, $serials, $settlement, $hasDue, $redeemed, $data, $till, $exchange, $soldBy) {
            $this->payments->requireSession($actor, $store['branch_id']);
            if ($hasDue) {
                $this->assertCredit($customer, $settlement['due']);
            }

            $saleId = (string) Str::uuid7();
            $number = $exchange?->saleNumber ?? $this->invoiceNumber($store);
            $now = now();

            $changes = [];
            foreach ($priced['lines'] as $i => $line) {
                if ($line['track_stock']) {
                    $changes[$i] = new StockChange($store['id'], $line['variant_id'], null, MovementType::Sale, $line['quantity'], allocateBatches: true);
                }
            }
            $reference = new StockReference('sale', $saleId, $number);
            $this->issueSerials($organizationId, $store['id'], array_values($data['lines']), $serials, $reference);
            $posted = $this->stockLedger->post(array_values($changes), $reference);
            $stock = array_combine(array_keys($changes), $posted);

            $costs = [];
            foreach ($priced['lines'] as $i => $line) {
                $unitCost = isset($stock[$i]) ? $stock[$i]['unit_cost'] : Decimal::round($variants[$line['variant_id']]['purchase_price'], 4);
                $costs[$i] = ['unit_cost' => $unitCost, 'cost_total' => Money::ofProduct($line['quantity'], $unitCost, $priced['currency'])];
            }

            $sale = Sale::query()->create([
                'id' => $saleId,
                'organization_id' => $organizationId,
                'branch_id' => $store['branch_id'],
                'store_id' => $store['id'],
                'number' => $number,
                'customer_id' => $customer['id'] ?? null,
                'sold_by_user_id' => $soldBy,
                'status' => SaleStatus::Completed,
                'tax_mode' => $priced['tax_mode'],
                'currency' => $priced['currency'],
                'subtotal' => $priced['subtotal'],
                'item_discount_total' => $priced['item_discount_total'],
                'invoice_discount_type' => $priced['invoice_discount']['type'] ?? null,
                'invoice_discount_value' => $priced['invoice_discount']['value'] ?? null,
                'invoice_discount_source' => $priced['invoice_discount']['source'] ?? null,
                'invoice_discount_total' => $priced['invoice_discount_total'],
                'tax_total' => $priced['tax_total'],
                'total' => $priced['total'],
                'rounding_total' => $settlement['rounding'],
                'paid_total' => $settlement['paid_total'],
                'change_total' => $settlement['change'],
                'due_total' => $settlement['due'],
                'cost_total' => array_reduce($costs, fn (Money $sum, array $c) => $sum->plus($c['cost_total']), Money::zero($priced['currency']))->amount(),
                'notes' => filled($data['notes'] ?? null) ? trim($data['notes']) : null,
                'sold_at' => $now,
                'created_by' => $actor->getAuthIdentifier(),
                // POS1a: the applied coupon and the manager who approved the manual discounts.
                'coupon_code' => $till['coupon_code'],
                'discount_approved_by' => $till['discount_approval']['approver_id'] ?? null,
            ]);
            $this->tillCheckout->settle($sale, $till, $customer);

            foreach ($priced['lines'] as $i => $line) {
                $saleLine = SaleLine::query()->create([
                    'organization_id' => $organizationId,
                    'sale_id' => $sale->id,
                    'position' => $i,
                    'variant_id' => $line['variant_id'],
                    'product_name' => $line['product_name'],
                    'variant_name' => $line['variant_name'],
                    'sku' => $line['sku'],
                    'unit_code' => $line['unit_code'],
                    'quantity' => $line['quantity'],
                    'unit_price' => $line['unit_price'],
                    'discount_type' => $line['discount']['type'] ?? null,
                    'discount_value' => $line['discount']['value'] ?? null,
                    'line_subtotal' => $line['line_subtotal'],
                    'discount_amount' => $line['discount_amount'],
                    'invoice_discount_share' => $line['invoice_discount_share'],
                    'net_amount' => $line['net_amount'],
                    'tax_rate' => $line['tax_rate'],
                    'tax_amount' => $line['tax_amount'],
                    'line_total' => $line['line_total'],
                    'unit_cost' => $costs[$i]['unit_cost'],
                    'cost_total' => $costs[$i]['cost_total']->amount(),
                    'created_at' => $now,
                    // POS1a: list vs. charged price, who approved a changed price, the line's promotion.
                    'list_price' => $line['list_price'],
                    'price_source' => $line['price_source'],
                    'price_approved_by' => $till['price_approvals'][$i]['approver_id'] ?? null,
                    'price_approval_id' => $till['price_approvals'][$i]['id'] ?? null,
                    'promotion_discount' => $line['promotion_discount'],
                    'promotion_name' => $line['promotion']['name'] ?? null,
                ]);

                foreach ($stock[$i]['allocations'] ?? [] as $allocation) {
                    SaleLineStock::query()->create([
                        'organization_id' => $organizationId,
                        'sale_line_id' => $saleLine->id,
                        'batch_id' => $allocation['batch_id'],
                        'quantity' => $allocation['quantity'],
                        'unit_cost' => $allocation['unit_cost'],
                    ]);
                }
                foreach ($serials[$i] ?? [] as $serial) {
                    SaleLineSerial::query()->create([
                        'organization_id' => $organizationId,
                        'sale_line_id' => $saleLine->id,
                        'variant_id' => $line['variant_id'],
                        'serial' => $serial,
                    ]);
                }
            }

            // POS1b: store credit and gift cards are spent here (gift card codes become "Gift card ••••1234").
            $settlement['payments'] = $this->storedValue->spend($settlement['payments'], $customer['id'] ?? null, $priced['currency'], $sale->id, $number);
            foreach ($settlement['payments'] as $payment) {
                SalePayment::query()->create([
                    'organization_id' => $organizationId,
                    'sale_id' => $sale->id,
                    'branch_id' => $store['branch_id'],
                    'kind' => 'payment',
                    'method' => $payment['method'],
                    'wallet' => $payment['wallet'] ?? null,
                    'amount' => $payment['amount'],
                    'tendered' => $payment['tendered'],
                    'reference' => $payment['reference'],
                    'created_by' => $actor->getAuthIdentifier(),
                    'created_at' => $now,
                ]);
            }

            $this->payments->record($actor, $store['branch_id'], array_values(array_map(
                fn (array $p) => new LedgerEntry(PaymentDirection::In, LedgerMethod::from($p['method']->value), $p['amount'], $customer['id'] ?? null, $p['reference'], wallet: $p['wallet'] ?? null),
                // Points, store credit, gift cards (POS1b) and exchanges (POS1c) are value, not money.
                array_filter($settlement['payments'], fn (array $p) => $p['method']->isLedgerMoney()),
            )), new PaymentSource('sale', $sale->id, $number));

            if ($customer !== null) {
                if (! Decimal::isZero($redeemed)) {
                    $this->loyalty->redeem($customer['id'], $redeemed, $sale->id, $number);
                }
                $this->loyalty->award($customer['id'], Decimal::sub($priced['total'], $redeemed, 2), $sale->id, $number);
            }
            $this->journals->queue('sale', $sale->id);
            // WH1: announced once the transaction commits (webhooks).
            event(new SaleCompleted($organizationId, $sale->id, $sale->branch_id));

            return $sale;
        });
    }

    /**
     * Takes the store branch's next invoice number (inside the caller's transaction). POS1c: an
     * exchange reserves it before its return is completed, so the return can name the new sale.
     *
     * @param  array<string, mixed>  $store
     */
    public function invoiceNumber(array $store): string
    {
        $key = "sale:{$store['branch_id']}";
        $prefix = $this->context->invoicePrefix().$store['branch_code'].'-';
        // BR1: one counter per branch and fiscal year, the year in the number (INV-DHK-2627-000001).
        if ($this->context->numbersPerFiscalYear()) {
            $year = $this->context->fiscalYear();
            $key .= ":{$year['start']}";
            $prefix .= $year['label'].'-';
        }

        return $this->sequences->next($this->context->organizationId(), $key, $prefix);
    }

    /**
     * @param  array<string, mixed>  $customer
     */
    private function assertCredit(array $customer, string $due): void
    {
        $this->credit->lock($customer['id']);
        $position = $this->credit->position($customer);

        if (Decimal::compare(Decimal::add($position['outstanding'], $due, 2), $position['credit_limit']) > 0) {
            throw new BusinessRuleViolation('CREDIT_LIMIT_EXCEEDED', "{$customer['name']} can owe at most {$position['credit_limit']}; {$position['outstanding']} is already outstanding.", [
                'credit_limit' => $position['credit_limit'],
                'outstanding' => $position['outstanding'],
                'available' => $position['available'],
                'due' => $due,
            ]);
        }
    }

    /**
     * Serial numbers for serial-tracked products: one per unit and none entered twice.
     *
     * @param  list<array<string, mixed>>  $lines
     * @param  array<string, array<string, mixed>>  $variants
     * @return array<int, list<string>>
     *
     * @throws ValidationException
     */
    private function serials(array $lines, array $variants): array
    {
        $errors = [];
        $result = [];
        $seen = [];

        foreach ($lines as $i => $line) {
            $variant = $variants[$line['variant_id']];
            $given = array_values(array_filter(array_map(fn ($s) => trim((string) $s), $line['serials'] ?? []), fn (string $s) => $s !== ''));

            if (! $variant['track_serials']) {
                if ($given !== []) {
                    $errors["lines.{$i}.serials"] = [__(':product does not track serial numbers.', ['product' => $variant['product_name']])];
                }

                continue;
            }

            $quantity = Decimal::round((string) $line['quantity'], 3);
            if (! Decimal::isWhole($quantity) || count($given) !== (int) Decimal::round($quantity, 0)) {
                $errors["lines.{$i}.serials"] = [__('Scan one serial number per unit of :product (:needed needed).', ['product' => $variant['product_name'], 'needed' => Decimal::round($quantity, 0)])];

                continue;
            }
            foreach ($given as $serial) {
                $key = $variant['variant_id'].'|'.mb_strtolower($serial);
                if (isset($seen[$key])) {
                    $errors["lines.{$i}.serials"] = [__('Serial :serial is entered twice.', ['serial' => $serial])];
                }
                $seen[$key] = true;
            }
            $result[$i] = $given;
        }

        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $result;
    }

    /**
     * HR3c: the salesperson of the sale — null when the cashier sold it themselves. Must be an
     * active user who may sell in the store's branch.
     */
    private function salesperson(TenantUser $actor, string $branchId, ?string $userId): ?string
    {
        if ($userId === null || $userId === (string) $actor->getAuthIdentifier()) {
            return null;
        }
        $organizationId = $this->context->organizationId();
        if (! $this->users->withPermissionInBranch($organizationId, 'pos.sell', $branchId)->contains('id', $userId)) {
            throw ValidationException::withMessages(['sold_by_user_id' => ['The selected salesperson cannot sell in this store.']]);
        }

        return $userId;
    }

    /**
     * ST2d: the sold serials leave the register (SERIAL_NOT_IN_STOCK unless in stock at the store,
     * or unknown while the store holds unregistered units), one call per variant, before the
     * stock leaves. Serials sold before the register (still on an uncancelled, unreturned sale
     * line) are refused too.
     *
     * @param  list<array<string, mixed>>  $lines
     * @param  array<int, list<string>>  $serials
     *
     * @throws ValidationException|BusinessRuleViolation
     */
    private function issueSerials(string $organizationId, string $storeId, array $lines, array $serials, StockReference $reference): void
    {
        $byVariant = [];
        foreach ($serials as $i => $given) {
            $byVariant[$lines[$i]['variant_id']] = [...$byVariant[$lines[$i]['variant_id']] ?? [], ...$given];
        }
        foreach ($byVariant as $variantId => $given) {
            $this->serialRegister->issue($storeId, $variantId, $given, SerialStatus::Sold, $reference);
        }

        $errors = [];
        foreach ($serials as $i => $given) {
            $sold = SaleLineSerial::query()
                ->where('organization_id', $organizationId)
                ->where('variant_id', $lines[$i]['variant_id'])
                ->whereNull('released_at')
                ->whereIn(DB::raw('lower(serial)'), array_map(mb_strtolower(...), $given))
                ->pluck('serial')
                ->all();
            if ($sold !== []) {
                $errors["lines.{$i}.serials"] = [__('Already sold: :serials.', ['serials' => implode(', ', $sold)])];
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
    }
}
