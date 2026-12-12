<?php

namespace App\Modules\Layaways\Application\Actions;

use App\Modules\Inventory\Application\Services\StoreAccess;
use App\Modules\Inventory\Domain\StockReference;
use App\Modules\Layaways\Application\Services\LayawayMoney;
use App\Modules\Layaways\Application\Services\LayawayStock;
use App\Modules\Layaways\Domain\LayawayStatus;
use App\Modules\Layaways\Infrastructure\Models\Layaway;
use App\Modules\Layaways\Infrastructure\Models\LayawayLine;
use App\Modules\Layaways\Infrastructure\Models\LayawaySettings;
use App\Modules\Sales\Application\Services\CartPricer;
use App\Modules\Sales\Application\Services\SalesContext;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Money;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * LAY1: makes a layaway from the till's cart — priced exactly as a sale would be today (list,
 * wholesale, tier and pack prices, manual discounts with the cashier's rights or a manager's
 * approval, promotions) and those prices are locked on the document. The goods are set aside
 * (stock leaves, never below zero), the first deposits go into the drawer. Needs a customer,
 * a due date within the program's limit and the minimum deposit. Serial-tracked goods cannot
 * be laid away (their serials are chosen at the sale).
 */
class CreateLayaway
{
    public function __construct(
        private readonly SalesContext $context,
        private readonly StoreAccess $storeAccess,
        private readonly CartPricer $pricer,
        private readonly SequenceGenerator $sequences,
        private readonly LayawayStock $stock,
        private readonly LayawayMoney $money,
    ) {}

    /**
     * @param  array<string, mixed>  $data  validated CreateLayawayRequest data
     *
     * @throws BusinessRuleViolation LAYAWAY_OFF, LAYAWAY_CUSTOMER_REQUIRED, LAYAWAY_SERIALS_UNSUPPORTED, LAYAWAY_DUE_DATE, LAYAWAY_DEPOSIT_TOO_SMALL, LAYAWAY_DEPOSIT_EXCEEDS_TOTAL, COUPON_INVALID, INSUFFICIENT_STOCK, CASH_SESSION_REQUIRED
     */
    public function __invoke(TenantUser $actor, array $data): Layaway
    {
        $organizationId = $this->context->organizationId();
        $settings = LayawaySettings::forOrganization($organizationId);
        if (! $settings->is_enabled) {
            throw new BusinessRuleViolation('LAYAWAY_OFF', 'Layaways are switched off for this shop.');
        }
        if (blank($data['customer_id'] ?? null)) {
            throw new BusinessRuleViolation('LAYAWAY_CUSTOMER_REQUIRED', 'Choose the customer the goods are set aside for.');
        }
        $store = $this->storeAccess->require($actor, $data['store_id']);
        [$priced, $variants, $customer] = $this->pricer->priceForCheckout($actor, $store, $data);
        if (($priced['coupon']['status'] ?? null) === 'invalid') {
            throw new BusinessRuleViolation('COUPON_INVALID', $priced['coupon']['message'] ?? 'This coupon code is not valid.', ['code' => $priced['coupon']['code'], 'reason' => $priced['coupon']['reason']]);
        }
        foreach ($priced['lines'] as $i => $line) {
            if ($line['track_serials']) {
                throw new BusinessRuleViolation('LAYAWAY_SERIALS_UNSUPPORTED', "{$line['product_name']} has serial numbers and cannot be laid away; sell it when it is collected.", ['line' => $i]);
            }
        }
        $currency = $priced['currency'];
        $total = Money::of($priced['total'], $currency);
        if (! $total->isPositive()) {
            throw new BusinessRuleViolation('LAYAWAY_DEPOSIT_EXCEEDS_TOTAL', 'A layaway needs something to pay for.');
        }

        $today = CarbonImmutable::today($this->timezone());
        $dueDate = CarbonImmutable::parse($data['due_date'], $this->timezone())->startOfDay();
        if ($dueDate->lessThanOrEqualTo($today) || $dueDate->greaterThan($today->addDays($settings->max_days))) {
            throw new BusinessRuleViolation('LAYAWAY_DUE_DATE', "The due date must be within the next {$settings->max_days} days.", ['max_days' => $settings->max_days, 'latest' => $today->addDays($settings->max_days)->toDateString()]);
        }

        $tenders = array_values($data['payments'] ?? []);
        $deposit = LayawayMoney::sum($tenders, $currency);
        $minimum = $total->percent($settings->min_deposit_percent);
        if ($deposit->lessThan($minimum)) {
            throw new BusinessRuleViolation('LAYAWAY_DEPOSIT_TOO_SMALL', "A deposit of at least {$minimum->amount()} ({$settings->min_deposit_percent}% of {$total->amount()}) is needed.", ['minimum' => $minimum->amount(), 'percent' => $settings->min_deposit_percent]);
        }
        if ($deposit->greaterThan($total)) {
            throw new BusinessRuleViolation('LAYAWAY_DEPOSIT_EXCEEDS_TOTAL', "The deposit {$deposit->amount()} is more than the total {$total->amount()}.", ['total' => $total->amount()]);
        }

        return DB::transaction(function () use ($actor, $organizationId, $store, $priced, $customer, $dueDate, $tenders, $data) {
            $id = (string) Str::uuid7();
            $number = $this->sequences->next($organizationId, "layaway:{$store['branch_id']}", "LAY-{$store['branch_code']}-");
            $set = $this->stock->setAside($store['id'], $priced['lines'], new StockReference('layaway', $id, $number));

            $layaway = Layaway::query()->create([
                'id' => $id,
                'organization_id' => $organizationId,
                'branch_id' => $store['branch_id'],
                'store_id' => $store['id'],
                'number' => $number,
                'status' => LayawayStatus::Open,
                'customer_id' => $customer['id'],
                'currency' => $priced['currency'],
                'tax_mode' => $priced['tax_mode'],
                'subtotal' => $priced['subtotal'],
                'item_discount_total' => $priced['item_discount_total'],
                'invoice_discount_total' => $priced['invoice_discount_total'],
                'tax_total' => $priced['tax_total'],
                'total' => $priced['total'],
                'deposit_total' => '0.00',
                'due_date' => $dueDate->toDateString(),
                'notes' => filled($data['notes'] ?? null) ? trim($data['notes']) : null,
                'created_by' => $actor->getAuthIdentifier(),
            ]);
            foreach ($priced['lines'] as $i => $line) {
                LayawayLine::query()->create([
                    'layaway_id' => $layaway->id,
                    'position' => $i,
                    'variant_id' => $line['variant_id'],
                    'product_name' => $line['product_name'],
                    'variant_name' => $line['variant_name'],
                    'sku' => $line['sku'],
                    'unit_code' => $line['unit_code'],
                    'quantity' => $line['quantity'],
                    'unit_price' => $line['unit_price'],
                    'price_source' => $line['price_source'],
                    'line_subtotal' => $line['line_subtotal'],
                    'discount_amount' => $line['discount_amount'],
                    'tax_rate' => $line['tax_rate'],
                    'tax_amount' => $line['tax_amount'],
                    'line_total' => $line['line_total'],
                    'track_stock' => $line['track_stock'],
                    'unit_cost' => $set[$i]['unit_cost'],
                    'stock_allocations' => $set[$i]['allocations'],
                ]);
            }
            $layaway->deposit_total = $this->money->deposit($actor, $layaway, $tenders);
            $layaway->save();

            return $layaway;
        });
    }

    private function timezone(): string
    {
        $timezone = $this->context->organization()['timezone'] ?? null;

        return is_string($timezone) && $timezone !== '' ? $timezone : (string) config('app.timezone');
    }
}
