<?php

namespace App\Modules\Layaways\Application\Actions;

use App\Modules\Layaways\Application\Services\LayawayMoney;
use App\Modules\Layaways\Application\Services\LayawayStock;
use App\Modules\Layaways\Domain\LayawayStatus;
use App\Modules\Layaways\Infrastructure\Models\Layaway;
use App\Modules\Layaways\Infrastructure\Models\LayawayLine;
use App\Modules\Sales\Application\Actions\CompleteSale;
use App\Modules\Sales\Domain\LayawayTender;
use App\Modules\Sales\Infrastructure\Models\Sale;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;

/**
 * LAY1: the pickup — the customer pays what is left and takes the goods. In one transaction
 * the set-aside stock comes back and an ordinary sale is made at the layaway's locked prices
 * and discounts (no approval needed again, no promotions re-applied), paid by the deposits
 * (`layaway` tender) and the tenders given; it must be paid in full. The sale earns loyalty
 * points, prints like any invoice, and can be returned (not cancelled).
 */
class CompleteLayaway
{
    public function __construct(
        private readonly LayawayStock $stock,
        private readonly CompleteSale $completeSale,
    ) {}

    /**
     * @param  list<array{method: string, amount: string, reference?: ?string, wallet?: ?string}>  $tenders
     *
     * @throws BusinessRuleViolation LAYAWAY_NOT_OPEN, LAYAWAY_BALANCE_DUE, CASH_SESSION_REQUIRED
     */
    public function __invoke(TenantUser $actor, Layaway $layaway, array $tenders, ?string $soldByUserId = null): Sale
    {
        return DB::transaction(function () use ($actor, $layaway, $tenders, $soldByUserId) {
            /** @var Layaway $locked */
            $locked = Layaway::query()->whereKey($layaway->id)->lockForUpdate()->firstOrFail();
            if ($locked->status !== LayawayStatus::Open) {
                throw new BusinessRuleViolation('LAYAWAY_NOT_OPEN', "{$locked->number} is {$locked->status->value}.");
            }
            // What is tendered must cover the balance (the sale's own check is the backstop).
            $balance = Decimal::sub($locked->total, $locked->deposit_total, 2);
            $tendered = LayawayMoney::sum($tenders, $locked->currency)->amount();
            if (Decimal::compare($tendered, $balance) < 0) {
                $due = Decimal::sub($balance, $tendered, 2);
                throw new BusinessRuleViolation('LAYAWAY_BALANCE_DUE', "{$due} is still unpaid; a layaway is collected when it is paid in full.", ['due' => $due, 'balance' => $balance]);
            }
            $this->stock->release($locked, 'layaway_pickup');

            $cart = [
                'store_id' => $locked->store_id,
                'customer_id' => $locked->customer_id,
                'sold_by_user_id' => $soldByUserId,
                'lines' => $locked->lines->map(fn (LayawayLine $line) => [
                    'variant_id' => $line->variant_id,
                    'quantity' => $line->quantity,
                    'unit_price' => $line->unit_price,
                    'discount' => Decimal::isZero($line->discount_amount) ? null : ['type' => 'amount', 'value' => $line->discount_amount],
                ])->values()->all(),
                'invoice_discount' => Decimal::isZero($locked->invoice_discount_total) ? null : ['type' => 'amount', 'value' => $locked->invoice_discount_total],
                'notes' => trim("Layaway {$locked->number}".($locked->notes !== null ? ". {$locked->notes}" : '')),
                'payments' => $tenders,
                // Set by the server only: the pricer repeats these prices and discounts as they are.
                'locked_prices' => true,
            ];
            $sale = ($this->completeSale)($actor, $cart, null, new LayawayTender($locked->deposit_total, $locked->id, $locked->number));
            if (! Decimal::isZero($sale->due_total)) {
                throw new BusinessRuleViolation('LAYAWAY_BALANCE_DUE', "{$sale->due_total} is still unpaid; a layaway is collected when it is paid in full.", ['due' => $sale->due_total]);
            }

            $locked->forceFill([
                'status' => LayawayStatus::Completed,
                'completed_sale_id' => $sale->id,
                'completed_at' => now(),
            ])->save();

            return $sale;
        });
    }
}
